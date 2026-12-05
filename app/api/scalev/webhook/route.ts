import { createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { Json } from "@/lib/database.types";
import {
  getOrderByScalevOrderId,
  getOrderByScalevOrderPk,
  getOrderByScalevPgReferenceId,
} from "@/lib/actions/orders";
import { getOrderForStatusById } from "@/lib/payment/order-status-reads";
import { transitionOrderPaymentState } from "@/lib/payment/payment-state";
import {
  createScalevWebhookEvent,
  updateScalevWebhookEvent,
} from "@/lib/scalev/webhook-events";
import {
  markDiscountRedemptionSucceeded,
  markDiscountRedemptionVoid,
} from "@/lib/discounts/service";
import { createVoucherOnPaymentSuccess } from "@/lib/payment/voucher-service";
import { sanitizeScalevPublicUrl } from "@/lib/scalev/urls";
import { getScalevConfig } from "@/lib/scalev/config";
import { retrieveScalevOrder } from "@/lib/scalev/client";
import { verifyScalevOrderForLocalOrder } from "@/lib/scalev/order-verification";
import { reportPaymentAlert } from "@/lib/payment/payment-alerts";
import { resolveScalevProviderEventAt } from "@/lib/scalev/provider-event-time";
import type {
  ScalevNormalizedPaymentStatus,
  ScalevWebhookPayload,
  ScalevWebhookPaymentStatusChangedData,
} from "@/lib/scalev/types";

function buildWebhookEventHash(rawBody: string) {
  return createHmac("sha256", "scalev-webhook-event")
    .update(rawBody, "utf8")
    .digest("hex");
}

function toJsonValue(value: unknown): Json | null {
  if (value === undefined) {
    return null;
  }

  return JSON.parse(JSON.stringify(value)) as Json;
}

function isScalevWebhookPayload(value: unknown): value is ScalevWebhookPayload {
  return (
    typeof value === "object" &&
    value !== null &&
    "event" in value &&
    typeof (value as { event?: unknown }).event === "string"
  );
}

function validateWebhookSignature(
  rawBody: string,
  signature: string | null
): boolean {
  const config = getScalevConfig();

  if (!config.webhookSigningSecret) {
    if (process.env.NODE_ENV === "production") {
      console.error("[Scalev Webhook] Missing SCALEV_WEBHOOK_SIGNING_SECRET in production");
      return false;
    }

    console.warn("[Scalev Webhook] Signature verification disabled outside production");
    return true;
  }

  if (!signature) {
    console.error("[Scalev Webhook] Missing X-Scalev-Hmac-Sha256 header");
    return false;
  }

  const expectedSignature = createHmac("sha256", config.webhookSigningSecret)
    .update(rawBody, "utf8")
    .digest("base64");

  const providedBuffer = Buffer.from(signature, "utf8");
  const expectedBuffer = Buffer.from(expectedSignature, "utf8");

  if (providedBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return timingSafeEqual(providedBuffer, expectedBuffer);
}

function normalizeWebhookPaymentStatus(
  paymentStatus?: string | null
): ScalevNormalizedPaymentStatus {
  const normalized = paymentStatus?.toLowerCase();

  switch (normalized) {
    case "paid":
    case "settled":
      return "COMPLETED";
    case "refunded":
      return "REFUNDED";
    case "failed":
    case "expired":
    case "canceled":
    case "cancelled":
      return "FAILED";
    default:
      return "PENDING";
  }
}

function extractWebhookProviderEventAt(
  payload: ScalevWebhookPaymentStatusChangedData
): string | null {
  return [
    payload.settled_time,
    payload.paid_time,
    payload.conflict_time,
    payload.unpaid_time,
    payload.last_updated_at,
  ].find(
    (value): value is string =>
      typeof value === "string" &&
      value.trim().length > 0 &&
      Number.isFinite(Date.parse(value))
  ) ?? null;
}

async function findOrderFromWebhook(payload: ScalevWebhookPaymentStatusChangedData) {
  if (payload.id) {
    const order = await getOrderByScalevOrderPk(payload.id);
    if (order) {
      return order;
    }
  }

  if (payload.pg_reference_id) {
    const order = await getOrderByScalevPgReferenceId(payload.pg_reference_id);
    if (order) {
      return order;
    }
  }

  if (payload.order_id) {
    return getOrderByScalevOrderId(payload.order_id);
  }

  return null;
}

const RETRY_LATER_STATUS = 503;

function retryLater(message: string) {
  return NextResponse.json(
    { status: "error", message },
    { status: RETRY_LATER_STATUS }
  );
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    provider: "scalev",
    message: "Webhook endpoint is ready",
  });
}

export async function HEAD() {
  return new NextResponse(null, { status: 200 });
}

export async function POST(request: NextRequest) {
  const receivedAt = new Date().toISOString();
  const rawBody = await request.text();
  const signature = request.headers.get("X-Scalev-Hmac-Sha256");
  const eventHash = buildWebhookEventHash(rawBody);

  if (!validateWebhookSignature(rawBody, signature)) {
    const invalidSignatureRecord = await createScalevWebhookEvent({
      event_type: "invalid_signature",
      external_event_hash: eventHash,
      signature,
      payload: null,
      processing_status: "failed",
      processing_message: "Invalid webhook signature",
      processed_at: new Date().toISOString(),
    });

    if (invalidSignatureRecord) {
      await updateScalevWebhookEvent(invalidSignatureRecord.id, {
        processing_status: "failed",
        processing_message: "Invalid webhook signature",
        processed_at: new Date().toISOString(),
      });
    }

    return NextResponse.json(
      { status: "error", message: "Invalid signature" },
      { status: 401 }
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    const invalidJsonRecord = await createScalevWebhookEvent({
      event_type: "invalid_json",
      external_event_hash: eventHash,
      signature,
      payload: null,
      processing_status: "failed",
      processing_message: "Invalid JSON payload",
      processed_at: new Date().toISOString(),
    });

    if (invalidJsonRecord) {
      await updateScalevWebhookEvent(invalidJsonRecord.id, {
        processing_status: "failed",
        processing_message: "Invalid JSON payload",
        processed_at: new Date().toISOString(),
      });
    }

    return NextResponse.json(
      { status: "error", message: "Invalid JSON" },
      { status: 400 }
    );
  }

  if (!isScalevWebhookPayload(body)) {
    const invalidPayloadRecord = await createScalevWebhookEvent({
      event_type: "invalid_payload",
      external_event_hash: eventHash,
      signature,
      payload: toJsonValue(body),
      processing_status: "ignored",
      processing_message: "Ignored invalid payload",
      processed_at: new Date().toISOString(),
    });

    if (invalidPayloadRecord) {
      await updateScalevWebhookEvent(invalidPayloadRecord.id, {
        processing_status: "ignored",
        processing_message: "Ignored invalid payload",
        processed_at: new Date().toISOString(),
      });
    }

    return NextResponse.json(
      { status: "ok", message: "Ignored invalid payload" },
      { status: 200 }
    );
  }

  const webhookEvent = await createScalevWebhookEvent({
    event_type: body.event,
    external_event_hash: eventHash,
    signature,
    payload: toJsonValue(body),
    scalev_order_pk:
      typeof body.data === "object" && body.data !== null && "id" in body.data
        ? String((body.data as { id?: unknown }).id || "") || null
        : null,
    scalev_order_id:
      typeof body.data === "object" && body.data !== null && "order_id" in body.data
        ? String((body.data as { order_id?: unknown }).order_id || "") || null
        : null,
    scalev_pg_reference_id:
      typeof body.data === "object" && body.data !== null && "pg_reference_id" in body.data
        ? String((body.data as { pg_reference_id?: unknown }).pg_reference_id || "") || null
        : null,
    payment_status:
      typeof body.data === "object" && body.data !== null && "payment_status" in body.data
        ? String((body.data as { payment_status?: unknown }).payment_status || "") || null
        : null,
    processing_status: "received",
  });

  if (
    webhookEvent?.processed_at &&
    ["processed", "ignored"].includes(webhookEvent.processing_status)
  ) {
    return NextResponse.json({ status: "ok", message: "Duplicate event ignored" });
  }

  if (body.event === "business.test_event") {
    if (webhookEvent) {
      await updateScalevWebhookEvent(webhookEvent.id, {
        processing_status: "processed",
        processing_message: "Test event acknowledged",
        processed_at: new Date().toISOString(),
      });
    }

    return NextResponse.json({ status: "ok", message: "Test event acknowledged" });
  }

  if (body.event !== "order.payment_status_changed") {
    if (webhookEvent) {
      await updateScalevWebhookEvent(webhookEvent.id, {
        processing_status: "ignored",
        processing_message: "Event ignored",
        processed_at: new Date().toISOString(),
      });
    }

    return NextResponse.json({ status: "ok", message: "Event ignored" });
  }

  const data = body.data as ScalevWebhookPaymentStatusChangedData | undefined;
  if (!data) {
    if (webhookEvent) {
      await updateScalevWebhookEvent(webhookEvent.id, {
        processing_status: "ignored",
        processing_message: "Missing event data",
        processed_at: new Date().toISOString(),
      });
    }

    return NextResponse.json(
      { status: "ok", message: "Missing event data" },
      { status: 200 }
    );
  }

  const order = await findOrderFromWebhook(data);
  if (!order) {
    console.warn("[Scalev Webhook] Unable to match webhook to a local order.");
    if (webhookEvent) {
      await updateScalevWebhookEvent(webhookEvent.id, {
        processing_status: "ignored",
        processing_message: "Order not found",
        processed_at: new Date().toISOString(),
      });
    }

    return NextResponse.json({ status: "ok", message: "Order not found" });
  }

  const normalizedStatus = normalizeWebhookPaymentStatus(data.payment_status);

  if (normalizedStatus === "COMPLETED") {
    const scalevOrderPk = order.scalev_order_pk || (data.id ? String(data.id) : null);
    let verification: ReturnType<typeof verifyScalevOrderForLocalOrder> | null = null;

    if (scalevOrderPk) {
      try {
        const scalevOrder = await retrieveScalevOrder(scalevOrderPk);
        verification = verifyScalevOrderForLocalOrder(
          order,
          scalevOrder,
          getScalevConfig().storeUniqueId
        );
      } catch {
        verification = null;
      }
    }

    if (!verification) {
      reportPaymentAlert("payment_verification_incomplete", {
        orderId: order.id,
        reason: "scalev_order_unavailable",
      });
      if (webhookEvent) {
        await updateScalevWebhookEvent(webhookEvent.id, {
          order_id: order.id,
          processing_status: "failed",
          processing_message: "Payment verification unavailable",
          processed_at: new Date().toISOString(),
        });
      }
      return retryLater("Payment verification unavailable");
    }

    if (!verification.ok) {
      reportPaymentAlert("payment_verification_rejected", {
        orderId: order.id,
        reason: verification.reason,
      });
      if (webhookEvent) {
        await updateScalevWebhookEvent(webhookEvent.id, {
          order_id: order.id,
          processing_status: "failed",
          processing_message: `Payment verification rejected: ${verification.reason}`,
          processed_at: new Date().toISOString(),
        });
      }
      return NextResponse.json({
        status: "ok",
        message: "Payment verification rejected",
      });
    }

    if (verification.unverifiedFields.length > 0) {
      reportPaymentAlert("payment_verification_incomplete", {
        orderId: order.id,
        reason: `missing_${verification.unverifiedFields.join("_and_")}`,
      });
    }
  }
  const providerEvent = resolveScalevProviderEventAt(
    extractWebhookProviderEventAt(data),
    receivedAt,
    "webhook"
  );
  const gatewayUpdate = {
    paymentProvider: "scalev",
    transactionId: data.pg_reference_id || order.payment_transaction_id,
    paymentType: data.payment_method || order.scalev_payment_method,
    transactionTime: providerEvent.timestamp,
    paymentLink: sanitizeScalevPublicUrl(order.payment_link),
    scalevOrderPk: data.id || order.scalev_order_pk,
    scalevOrderId: data.order_id || order.scalev_order_id,
    scalevPgReferenceId: data.pg_reference_id || order.scalev_pg_reference_id,
    scalevPaymentMethod: data.payment_method || order.scalev_payment_method,
    scalevSubPaymentMethod:
      data.sub_payment_method || order.scalev_sub_payment_method,
    scalevStoreUniqueId: order.scalev_store_unique_id,
    scalevRawStatus: order.scalev_raw_status,
    scalevRawPaymentStatus: data.payment_status || order.scalev_raw_payment_status,
    scalevLastCheckedAt: receivedAt,
  };

  const transition = await transitionOrderPaymentState({
    orderId: order.id,
    targetStatus: normalizedStatus,
    provider: "scalev",
    providerEventAt: providerEvent.timestamp,
    providerEventAtIsFallback: providerEvent.isFallback,
    gatewayUpdate,
  });

  if (!transition.accepted) {
    if (webhookEvent) {
      await updateScalevWebhookEvent(webhookEvent.id, {
        order_id: order.id,
        processing_status:
          transition.reason === "database_error" ? "failed" : "ignored",
        processing_message: `Payment state update rejected: ${transition.reason}`,
        processed_at: new Date().toISOString(),
      });
    }

    if (transition.reason === "database_error") {
      return retryLater("Payment state update failed");
    }

    return NextResponse.json(
      { status: "ok", message: "Payment state update rejected" },
      { status: 200 }
    );
  }

  if (transition.currentStatus === "PENDING") {
    if (webhookEvent) {
      await updateScalevWebhookEvent(webhookEvent.id, {
        order_id: order.id,
        processing_status: "processed",
        processing_message: "Pending status recorded",
        processed_at: new Date().toISOString(),
      });
    }

    return NextResponse.json({ status: "ok", message: "Pending status recorded" });
  }

  if (transition.currentStatus === "FAILED") {
    const redemptionVoided = await markDiscountRedemptionVoid(order.id);
    if (!redemptionVoided) {
      if (webhookEvent) {
        await updateScalevWebhookEvent(webhookEvent.id, {
          order_id: order.id,
          processing_status: "failed",
          processing_message: "Failed to void discount redemption",
          processed_at: new Date().toISOString(),
        });
      }

      return NextResponse.json(
        { status: "ok", message: "Failed to void discount redemption" },
        { status: 200 }
      );
    }

    if (webhookEvent) {
      await updateScalevWebhookEvent(webhookEvent.id, {
        order_id: order.id,
        processing_status: "processed",
        processing_message: "Failure status recorded",
        processed_at: new Date().toISOString(),
      });
    }

    return NextResponse.json({ status: "ok", message: "Failure status recorded" });
  }

  if (transition.currentStatus === "REFUNDED") {
    if (webhookEvent) {
      await updateScalevWebhookEvent(webhookEvent.id, {
        order_id: order.id,
        processing_status: "processed",
        processing_message: "Refund status recorded",
        processed_at: new Date().toISOString(),
      });
    }

    return NextResponse.json({ status: "ok", message: "Refund status recorded" });
  }

  const acceptedOrder = await getOrderForStatusById(order.id);
  if (!acceptedOrder || acceptedOrder.payment_status !== "COMPLETED") {
    if (webhookEvent) {
      await updateScalevWebhookEvent(webhookEvent.id, {
        order_id: order.id,
        processing_status: "failed",
        processing_message: "Completed order could not be reloaded",
        processed_at: new Date().toISOString(),
      });
    }
    reportPaymentAlert("paid_without_voucher", {
      orderId: order.id,
      reason: "completed_order_reload_failed",
    });
    return retryLater("Completed order could not be reloaded");
  }

  const redemptionSucceeded = await markDiscountRedemptionSucceeded(order.id);
  if (!redemptionSucceeded) {
    if (webhookEvent) {
      await updateScalevWebhookEvent(webhookEvent.id, {
        order_id: order.id,
        processing_status: "failed",
        processing_message: "Failed to synchronize discount redemption",
        processed_at: new Date().toISOString(),
      });
    }

    reportPaymentAlert("paid_without_voucher", {
      orderId: order.id,
      reason: "discount_redemption_sync_failed",
    });
    return retryLater("Failed to synchronize discount redemption");
  }

  let processingStatus: "processed" | "failed" = "processed";
  let processingMessage = "Webhook processed";

  try {
    const result = await createVoucherOnPaymentSuccess(acceptedOrder);
    if (!result.success) {
      processingStatus = "failed";
      processingMessage = result.error || "Payment completed, but voucher creation failed";
    }
  } catch {
    processingStatus = "failed";
    processingMessage = "Payment completed, but voucher creation failed";
  }

  if (webhookEvent) {
    await updateScalevWebhookEvent(webhookEvent.id, {
      order_id: order.id,
      processing_status: processingStatus,
      processing_message: processingMessage,
      processed_at: new Date().toISOString(),
    });
  }

  if (processingStatus === "failed") {
    // Voucher issuance is idempotent (source_order_id / source_order_item_id
    // links), so asking Scalev to retry can never double-issue.
    reportPaymentAlert("paid_without_voucher", {
      orderId: order.id,
      reason: "voucher_issuance_failed",
    });
    return retryLater("Voucher issuance failed");
  }

  return NextResponse.json({ status: "ok", message: "Webhook processed" });
}
