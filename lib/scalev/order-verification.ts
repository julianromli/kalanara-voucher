import type { ScalevOrderRecord } from "@/lib/scalev/types";

export type ScalevOrderVerificationResult =
  | { ok: true; unverifiedFields: Array<"amount" | "store"> }
  | { ok: false; reason: "amount_mismatch" | "store_mismatch" };

interface LocalOrderForVerification {
  total_amount: number;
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
 * Fields Scalev does not return are reported as unverified instead of
 * rejected, so a response-shape change cannot silently block every voucher.
 */
export function verifyScalevOrderForLocalOrder(
  localOrder: LocalOrderForVerification,
  scalevOrder: ScalevOrderRecord,
  fallbackStoreUniqueId?: string
): ScalevOrderVerificationResult {
  const unverifiedFields: Array<"amount" | "store"> = [];

  const expectedStore =
    localOrder.scalev_store_unique_id || fallbackStoreUniqueId || null;
  const actualStore = scalevOrder.store?.unique_id ?? null;
  if (expectedStore && actualStore) {
    if (expectedStore !== actualStore) {
      return { ok: false, reason: "store_mismatch" };
    }
  } else {
    unverifiedFields.push("store");
  }

  const paidAmount = parseAmount(scalevOrder.gross_revenue);
  const expectedAmount = parseAmount(localOrder.total_amount);
  if (paidAmount !== null && expectedAmount !== null) {
    if (paidAmount < expectedAmount) {
      return { ok: false, reason: "amount_mismatch" };
    }
  } else {
    unverifiedFields.push("amount");
  }

  return { ok: true, unverifiedFields };
}
