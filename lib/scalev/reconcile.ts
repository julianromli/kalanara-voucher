import "server-only";

import {
  getOrderForStatusById,
  getOrderStatusDetailsWithItemsById,
} from "@/lib/payment/order-status-reads";
import {
  transitionOrderPaymentState,
  type GatewayPaymentUpdate,
  type PaymentTransitionResult,
} from "@/lib/payment/payment-state";
import { createVoucherOnPaymentSuccess } from "@/lib/payment/voucher-service";
import {
  checkScalevPaymentStatus,
  checkScalevSettlementStatus,
  getScalevOrderByPgReference,
  retrieveScalevOrder,
} from "@/lib/scalev/client";
import {
  buildPaymentSnapshot,
  buildPublicOrderStatusWithItems,
} from "@/lib/scalev/mappers";
import { verifyPaidScalevOrder } from "@/lib/scalev/order-verification";
import { resolveScalevProviderEventAt } from "@/lib/scalev/provider-event-time";
import { sanitizeScalevPublicUrl } from "@/lib/scalev/urls";
import type {
  PublicOrderStatusPayload,
  ScalevPaymentSnapshot,
  ScalevPaymentStatusResponse,
} from "@/lib/scalev/types";

type StatusOrder = NonNullable<Awaited<ReturnType<typeof getOrderForStatusById>>>;

async function loadCurrentPublicStatus(
  internalOrderId: string,
  paymentInstructions?: PublicOrderStatusPayload["paymentInstructions"]
): Promise<PublicOrderStatusPayload | null> {
  const order = await getOrderStatusDetailsWithItemsById(internalOrderId);
  return order ? buildPublicOrderStatusWithItems(order, paymentInstructions) : null;
}

/**
 * First status payload for a freshly created order. It reads our own rows
 * only (no Scalev call), so create-payment can hand it to the status page.
 */
export function loadInitialPublicStatus(
  internalOrderId: string,
  paymentInstructions?: PublicOrderStatusPayload["paymentInstructions"]
) {
  return loadCurrentPublicStatus(internalOrderId, paymentInstructions);
}

function buildGatewayUpdate(
  snapshot: ScalevPaymentSnapshot,
  existingOrder: StatusOrder,
  orderPk: string,
  providerEventAt: string,
  receivedAt: string
): GatewayPaymentUpdate {
  return {
    paymentProvider: "scalev",
    transactionId:
      snapshot.pgReferenceId || existingOrder.payment_transaction_id,
    paymentType: snapshot.paymentMethod,
    transactionTime: providerEventAt,
    paymentLink:
      sanitizeScalevPublicUrl(snapshot.paymentLink) ||
      sanitizeScalevPublicUrl(existingOrder.payment_link),
    scalevOrderPk: snapshot.orderPk || orderPk,
    scalevOrderId: snapshot.orderId || existingOrder.scalev_order_id,
    scalevPgReferenceId:
      snapshot.pgReferenceId || existingOrder.scalev_pg_reference_id,
    scalevPaymentMethod:
      snapshot.paymentMethod || existingOrder.scalev_payment_method,
    scalevSubPaymentMethod:
      snapshot.subPaymentMethod || existingOrder.scalev_sub_payment_method,
    scalevStoreUniqueId: existingOrder.scalev_store_unique_id,
    scalevRawStatus: snapshot.rawStatus,
    scalevRawPaymentStatus: snapshot.rawPaymentStatus,
    scalevLastCheckedAt: receivedAt,
  };
}

function logRejectedReconciliation(transition: PaymentTransitionResult) {
  if (!transition.accepted) {
    // Do not log order/customer identifiers or provider payloads.
    console.warn(
      `[Scalev] Reconciliation payment transition stopped: ${transition.reason}.`
    );
  }
}

export async function reconcilePublicOrderStatusByInternalOrderId(
  internalOrderId: string
): Promise<PublicOrderStatusPayload | null> {
  const receivedAt = new Date().toISOString();
  const existingPublicOrder = await getOrderForStatusById(internalOrderId);
  if (!existingPublicOrder) {
    return null;
  }

  // The database issues vouchers when the order completes. Delivery is
  // idempotent, so each status check retries what is still outstanding.
  if (
    existingPublicOrder.payment_status === "COMPLETED" &&
    (existingPublicOrder.payment_provider === "complimentary" ||
      existingPublicOrder.order_items.some((item) => item.vouchers))
  ) {
    await createVoucherOnPaymentSuccess(existingPublicOrder);
    return loadCurrentPublicStatus(internalOrderId);
  }

  if (existingPublicOrder.payment_provider !== "scalev") {
    return buildPublicOrderStatusWithItems(existingPublicOrder);
  }

  let orderPk = existingPublicOrder.scalev_order_pk;
  let discoveredPayment: ScalevPaymentStatusResponse | null = null;

  if (!orderPk && existingPublicOrder.scalev_pg_reference_id) {
    const externalOrder = await getScalevOrderByPgReference(
      existingPublicOrder.scalev_pg_reference_id
    );

    if (externalOrder?.id) {
      orderPk = externalOrder.id;
      discoveredPayment = externalOrder as ScalevPaymentStatusResponse;
    }
  }

  if (!orderPk) {
    return buildPublicOrderStatusWithItems(existingPublicOrder);
  }

  const [payment, settlement] = await Promise.all([
    checkScalevPaymentStatus(orderPk).catch(() => null),
    checkScalevSettlementStatus(orderPk).catch(() => null),
  ]);

  let latestPayment = payment;
  if (!latestPayment) {
    const orderRecord = await retrieveScalevOrder(orderPk).catch(() => null);
    latestPayment =
      (orderRecord as ScalevPaymentStatusResponse | null) || discoveredPayment;
  }

  const discoveredSnapshot = discoveredPayment
    ? buildPaymentSnapshot(discoveredPayment, null)
    : null;
  const currentSnapshot = buildPaymentSnapshot(latestPayment, settlement);
  const snapshot: ScalevPaymentSnapshot = {
    ...currentSnapshot,
    paymentLink:
      currentSnapshot.paymentLink ?? discoveredSnapshot?.paymentLink ?? null,
  };
  const providerEvent = resolveScalevProviderEventAt(
    snapshot.providerEventAt,
    receivedAt,
    "reconciliation"
  );
  if (snapshot.normalizedStatus === "COMPLETED") {
    // Same amount + store check as the webhook. Rejected or unverifiable
    // payments are neither completed nor fulfilled; the order stays as it is
    // and the next status poll tries again.
    const verification = await verifyPaidScalevOrder(existingPublicOrder, orderPk);
    if (verification.status !== "verified") {
      return loadCurrentPublicStatus(
        internalOrderId,
        snapshot.paymentInstructions
      );
    }
  }

  const transition = await transitionOrderPaymentState({
    orderId: existingPublicOrder.id,
    targetStatus: snapshot.normalizedStatus,
    provider: "scalev",
    providerEventAt: providerEvent.timestamp,
    providerEventAtIsFallback: providerEvent.isFallback,
    gatewayUpdate: buildGatewayUpdate(
      snapshot,
      existingPublicOrder,
      orderPk,
      providerEvent.timestamp,
      receivedAt
    ),
  });
  if (!transition.accepted) {
    logRejectedReconciliation(transition);
    return loadCurrentPublicStatus(
      internalOrderId,
      snapshot.paymentInstructions
    );
  }

  if (transition.currentStatus === "COMPLETED") {
    // Always deliver: the vouchers already exist after the transition, but
    // their delivery may not have run. The outbox prevents duplicates.
    const latestOrder = await getOrderForStatusById(internalOrderId);
    if (latestOrder?.payment_status === "COMPLETED") {
      await createVoucherOnPaymentSuccess(latestOrder);
    }
  }

  return loadCurrentPublicStatus(internalOrderId, snapshot.paymentInstructions);
}
