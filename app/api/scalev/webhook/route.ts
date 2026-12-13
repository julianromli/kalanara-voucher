import { createHmac, timingSafeEqual } from "node:crypto";
import { after, NextRequest, NextResponse } from "next/server";
import type { Json } from "@/lib/database.types";
import { findOrderByScalevReferences } from "@/lib/payment/order-reads";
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
import { verifyPaidScalevOrder } from "@/lib/scalev/order-verification";
import { reportPaymentAlert } from "@/lib/payment/payment-alerts";
import { resolveScalevProviderEventAt } from "@/lib/scalev/provider-event-time";
import { sendMetaPurchaseEvent } from "@/lib/meta/conversions-api";
import type {
  ScalevNormalizedPaymentStatus,
  ScalevWebhookPayload,
  ScalevWebhookPaymentStatusChangedData,
} from "@/lib/scalev/types";

type ProcessingStatus = "processed" | "ignored" | "failed";

function buildWebhookEventHash(rawBody: string) {
  return createHmac("sha256", "scalev-webhook-event")
    .update(rawBody, "utf8")
    .digest("hex");
}

function isScalevWebhookPayload(value: unknown): value is ScalevWebhookPayload {
  return (
    typeof value === "object" &&
    value !== null &&
    "event" in value &&
    typeof (value as { event?: unknown }).event === "string"
  );
}

// The event's identifying fields as non-empty strings (Scalev sends some ids
// as numbers), read once for both the event row and the order lookup.
function readEventReferences(data: unknown) {
  const record =
    typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {};
  const read = (key: string) => String(record[key] || "") || null;
  return {
    scalevOrderPk: read("id"),
    scalevOrderId: read("order_id"),
    pgReferenceId: read("pg_reference_id"),
    paymentStatus: read("payment_status"),
  };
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

  // Payloads that are never processed are recorded once, already final.
  const recordRejected = (
    eventType: string,
    payload: Json | null,
    status: ProcessingStatus,
    message: string
  ) =>
    createScalevWebhookEvent({
      event_type: eventType,
      external_event_hash: eventHash,
      signature,
      payload,
      processing_status: status,
      processing_message: message,
      processed_at: new Date().toISOString(),
    });

  if (!validateWebhookSignature(rawBody, signature)) {
    await recordRejected("invalid_signature", null, "failed", "Invalid webhook signature");
    return NextResponse.json(
      { status: "error", message: "Invalid signature" },
      { status: 401 }
    );
  }

  let body: Json;
  try {
    body = JSON.parse(rawBody) as Json;
  } catch {
    await recordRejected("invalid_json", null, "failed", "Invalid JSON payload");
    return NextResponse.json(
      { status: "error", message: "Invalid JSON" },
      { status: 400 }
    );
  }

  if (!isScalevWebhookPayload(body)) {
    await recordRejected("invalid_payload", body, "ignored", "Ignored invalid payload");
    return NextResponse.json(
      { status: "ok", message: "Ignored invalid payload" },
      { status: 200 }
    );
  }

  const references = readEventReferences(body.data);
  const webhookEvent = await createScalevWebhookEvent({
    event_type: body.event,
    external_event_hash: eventHash,
    signature,
    payload: body,
    scalev_order_pk: references.scalevOrderPk,
    scalev_order_id: references.scalevOrderId,
    scalev_pg_reference_id: references.pgReferenceId,
    payment_status: references.paymentStatus,
    processing_status: "received",
  });

  // Set once the event is matched to a local order.
  let matchedOrderId: string | null = null;
  const finish = async (status: ProcessingStatus, message: string) => {
    if (webhookEvent) {
      await updateScalevWebhookEvent(webhookEvent.id, {
        ...(matchedOrderId ? { order_id: matchedOrderId } : {}),
        processing_status: status,
        processing_message: message,
        processed_at: new Date().toISOString(),
      });
    }
  };

  if (
    webhookEvent?.processed_at &&
    ["processed", "ignored"].includes(webhookEvent.processing_status)
  ) {
    return NextResponse.json({ status: "ok", message: "Duplicate event ignored" });
  }

  if (body.event === "business.test_event") {
    await finish("processed", "Test event acknowledged");
    return NextResponse.json({ status: "ok", message: "Test event acknowledged" });
  }

  if (body.event !== "order.payment_status_changed") {
    await finish("ignored", "Event ignored");
    return NextResponse.json({ status: "ok", message: "Event ignored" });
  }

  const data = body.data as ScalevWebhookPaymentStatusChangedData | undefined;
  if (!data) {
    await finish("ignored", "Missing event data");
    return NextResponse.json(
      { status: "ok", message: "Missing event data" },
      { status: 200 }
    );
  }

  const order = await findOrderByScalevReferences(references);
  if (!order) {
    console.warn("[Scalev Webhook] Unable to match webhook to a local order.");
    await finish("ignored", "Order not found");
    return NextResponse.json({ status: "ok", message: "Order not found" });
  }
  matchedOrderId = order.id;

  const normalizedStatus = normalizeWebhookPaymentStatus(data.payment_status);

  if (normalizedStatus === "COMPLETED") {
    const verification = await verifyPaidScalevOrder(
      order,
      order.scalev_order_pk || (data.id ? String(data.id) : null)
    );

    if (verification.status === "unverifiable") {
      await finish("failed", `Payment verification unavailable: ${verification.reason}`);
      return retryLater("Payment verification unavailable");
    }

    if (verification.status === "rejected") {
      await finish("failed", `Payment verification rejected: ${verification.reason}`);
      return NextResponse.json({
        status: "ok",
        message: "Payment verification rejected",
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
    await finish(
      transition.reason === "database_error" ? "failed" : "ignored",
      `Payment state update rejected: ${transition.reason}`
    );

    if (transition.reason === "database_error") {
      return retryLater("Payment state update failed");
    }

    return NextResponse.json(
      { status: "ok", message: "Payment state update rejected" },
      { status: 200 }
    );
  }

  if (transition.currentStatus === "PENDING") {
    await finish("processed", "Pending status recorded");

    return NextResponse.json({ status: "ok", message: "Pending status recorded" });
  }

  if (transition.currentStatus === "FAILED") {
    const redemptionVoided = await markDiscountRedemptionVoid(order.id);
    if (!redemptionVoided) {
      await finish("failed", "Failed to void discount redemption");

      return NextResponse.json(
        { status: "ok", message: "Failed to void discount redemption" },
        { status: 200 }
      );
    }

    await finish("processed", "Failure status recorded");

    return NextResponse.json({ status: "ok", message: "Failure status recorded" });
  }

  if (transition.currentStatus === "REFUNDED") {
    await finish("processed", "Refund status recorded");

    return NextResponse.json({ status: "ok", message: "Refund status recorded" });
  }

  const acceptedOrder = await getOrderForStatusById(order.id);
  if (!acceptedOrder || acceptedOrder.payment_status !== "COMPLETED") {
    await finish("failed", "Completed order could not be reloaded");
    reportPaymentAlert("paid_without_voucher", {
      orderId: order.id,
      reason: "completed_order_reload_failed",
    });
    return retryLater("Completed order could not be reloaded");
  }

  const redemptionSucceeded = await markDiscountRedemptionSucceeded(order.id);
  if (!redemptionSucceeded) {
    await finish("failed", "Failed to synchronize discount redemption");

    reportPaymentAlert("paid_without_voucher", {
      orderId: order.id,
      reason: "discount_redemption_sync_failed",
    });
    return retryLater("Failed to synchronize discount redemption");
  }

  // The sale is final here, whatever happens to voucher issuance below. Sent
  // after the response; never throws (3 s timeout) and dedupes by order id.
  after(() => sendMetaPurchaseEvent(acceptedOrder));

  let processingStatus: ProcessingStatus = "processed";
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

  await finish(processingStatus, processingMessage);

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
