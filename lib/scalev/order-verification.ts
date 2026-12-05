import "server-only";

import { reportPaymentAlert } from "@/lib/payment/payment-alerts";
import { retrieveScalevOrder } from "@/lib/scalev/client";
import { getScalevConfig } from "@/lib/scalev/config";
import type { ScalevOrderRecord } from "@/lib/scalev/types";

export type ScalevOrderVerificationResult =
  | { status: "verified" }
  | { status: "rejected"; reason: "amount_mismatch" | "store_mismatch" }
  | {
      status: "unverifiable";
      reason:
        | "missing_store"
        | "missing_amount"
        | "missing_store_and_amount"
        | "scalev_order_unavailable";
    };

export interface LocalOrderForVerification {
  id: string;
  total_amount: number | string | null;
  scalev_store_unique_id: string | null;
}

function parseAmount(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function parseStore(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/**
 * Compares the authoritative Scalev order with the stored local order before
 * a payment may be marked as completed.
 *
 * - Store: the Scalev store unique id must equal the store the order was
 *   created in.
 * - Amount: Scalev's gross revenue (what the buyer was charged) must cover the
 *   locally recomputed total. Higher values are allowed because buyer-paid
 *   gateway fees or PayLink income can be added on top.
 *
 * Missing or unparsable fields are "unverifiable": callers must not fulfill
 * and must retry later, so a response-shape change can never silently skip
 * the check.
 */
export function verifyScalevOrderForLocalOrder(
  localOrder: Omit<LocalOrderForVerification, "id">,
  scalevOrder: ScalevOrderRecord,
  fallbackStoreUniqueId?: string
): ScalevOrderVerificationResult {
  const expectedStore =
    parseStore(localOrder.scalev_store_unique_id) ?? parseStore(fallbackStoreUniqueId);
  const actualStore = parseStore(scalevOrder.store?.unique_id);
  const paidAmount = parseAmount(scalevOrder.gross_revenue);
  const expectedAmount = parseAmount(localOrder.total_amount);

  if (expectedStore && actualStore && expectedStore !== actualStore) {
    return { status: "rejected", reason: "store_mismatch" };
  }
  if (paidAmount !== null && expectedAmount !== null && paidAmount < expectedAmount) {
    return { status: "rejected", reason: "amount_mismatch" };
  }

  const storeMissing = !expectedStore || !actualStore;
  const amountMissing = paidAmount === null || expectedAmount === null;
  if (storeMissing && amountMissing) {
    return { status: "unverifiable", reason: "missing_store_and_amount" };
  }
  if (storeMissing) {
    return { status: "unverifiable", reason: "missing_store" };
  }
  if (amountMissing) {
    return { status: "unverifiable", reason: "missing_amount" };
  }

  return { status: "verified" };
}

/**
 * Fetches the Scalev order and verifies it against the local order. Shared by
 * the webhook and the public-status reconcile poll so both paths apply the
 * same rules. Raises PII-free alerts for rejected and unverifiable results.
 */
export async function verifyPaidScalevOrder(
  localOrder: LocalOrderForVerification,
  scalevOrderPk: string | number | null | undefined
): Promise<ScalevOrderVerificationResult> {
  let result: ScalevOrderVerificationResult = {
    status: "unverifiable",
    reason: "scalev_order_unavailable",
  };

  if (scalevOrderPk) {
    try {
      const scalevOrder = await retrieveScalevOrder(String(scalevOrderPk));
      if (scalevOrder) {
        result = verifyScalevOrderForLocalOrder(
          localOrder,
          scalevOrder,
          getScalevConfig().storeUniqueId
        );
      }
    } catch {
      // Keep the default "unavailable" result. Do not log provider errors,
      // which may echo order payloads.
    }
  }

  if (result.status === "rejected") {
    reportPaymentAlert("payment_verification_rejected", {
      orderId: localOrder.id,
      reason: result.reason,
    });
  } else if (result.status === "unverifiable") {
    reportPaymentAlert("payment_verification_incomplete", {
      orderId: localOrder.id,
      reason: result.reason,
    });
  }

  return result;
}
