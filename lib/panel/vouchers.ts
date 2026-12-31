import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";
import { DASHBOARD_STATS_CACHE_TAG } from "@/lib/cache-tags";
import { RECEIPT_KEY_PATTERN } from "@/lib/panel/members";
import { VOUCHER_CODE_PATTERN } from "@/lib/payment/voucher-code";
import { getAdminClient } from "@/lib/supabase/admin";
import { throwDbError } from "@/lib/panel/route";

/** How far back a late retry may date a redemption. */
export const VOUCHER_REDEEM_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_FUTURE_MS = 5 * 60 * 1000;

/**
 * `redeemedAt` is the receipt's own time and is stored as vouchers.redeemed_at.
 * It doubles as the proof that a redemption belongs to that receipt: a retry
 * with the same time is a replay, and only the same time can undo it.
 */
export const voucherReceiptSchema = z.object({
  code: z
    .string()
    .trim()
    .transform((value) => value.toUpperCase())
    .pipe(z.string().regex(VOUCHER_CODE_PATTERN)),
  receiptKey: z.string().regex(RECEIPT_KEY_PATTERN),
  redeemedAt: z.iso.datetime({ offset: true }).transform((value) => new Date(value).toISOString()),
});

export function isAcceptableRedeemTime(redeemedAt: string, now: number = Date.now()): boolean {
  const age = now - new Date(redeemedAt).getTime();
  return age >= -MAX_FUTURE_MS && age <= VOUCHER_REDEEM_MAX_AGE_MS;
}

export async function loadVoucherState(code: string) {
  const { data, error } = await getAdminClient()
    .from("vouchers")
    .select("id, expiry_date, is_redeemed, redeemed_at")
    .eq("code", code)
    .maybeSingle();
  if (error) throwDbError(error);
  return data;
}

/**
 * `amount` on a voucher is the list price. The price after discount lives on
 * the order that issued it. `paidAmount` is null when no order is linked
 * (vouchers made by hand), never a guess.
 */
export async function loadVoucherPaidAmount(
  code: string
): Promise<{ listAmount: number; paidAmount: number | null } | null> {
  const db = getAdminClient();
  const { data: voucher, error } = await db
    .from("vouchers")
    .select("amount, source_order_id, source_order_item_id")
    .eq("code", code)
    .maybeSingle();
  if (error) throwDbError(error);
  if (!voucher) return null;

  let paid: number | null = null;
  if (voucher.source_order_item_id) {
    const item = await db
      .from("order_items")
      .select("final_unit_price")
      .eq("id", voucher.source_order_item_id)
      .maybeSingle();
    if (item.error) throwDbError(item.error);
    paid = item.data?.final_unit_price ?? null;
  } else if (voucher.source_order_id) {
    const order = await db
      .from("orders")
      .select("subtotal_amount, discount_amount, total_amount")
      .eq("id", voucher.source_order_id)
      .maybeSingle();
    if (order.error) throwDbError(order.error);
    if (order.data) {
      const { subtotal_amount: subtotal, discount_amount: discount, total_amount: total } = order.data;
      paid = subtotal > 0 ? Math.max(0, subtotal - (discount ?? 0)) : total;
    }
  }
  return { listAmount: voucher.amount, paidAmount: paid === null ? null : Math.round(paid) };
}

export function isSameInstant(a: string | null, b: string): boolean {
  return a !== null && new Date(a).getTime() === new Date(b).getTime();
}

/** Same refresh as a redemption made in the voucher admin. */
export function revalidateVoucherPages() {
  revalidateTag(DASHBOARD_STATS_CACHE_TAG, "max");
  revalidatePath("/admin/dashboard", "page");
  revalidatePath("/admin/vouchers", "page");
  revalidatePath("/admin/purchases", "page");
  revalidatePath("/review/[id]", "page");
}
