import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";
import { DASHBOARD_STATS_CACHE_TAG } from "@/lib/cache-tags";
import { RECEIPT_KEY_PATTERN } from "@/lib/panel/members";
import { VOUCHER_CODE_PATTERN } from "@/lib/payment/voucher-code";
import { getAdminClient } from "@/lib/supabase/admin";
import { throwDbError } from "@/lib/panel/route";
import { rpcResult } from "@/lib/vouchers/status";

/** How far back a late retry may date a redemption. */
export const VOUCHER_REDEEM_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_FUTURE_MS = 5 * 60 * 1000;

/**
 * `redeemedAt` is the receipt's own time and is stored on the redeemed
 * session. `receiptKey` proves that a redemption belongs to that receipt: a
 * retry is a replay, and only the same receipt can undo it. Redemptions made
 * before receipt keys were stored still match on `redeemedAt`.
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

export const voucherRedeemSchema = voucherReceiptSchema.extend({
  /** The session to redeem, from the price endpoint. Default: the next unused one. */
  sessionId: z.guid().nullish(),
});

export function isAcceptableRedeemTime(redeemedAt: string, now: number = Date.now()): boolean {
  const age = now - new Date(redeemedAt).getTime();
  return age >= -MAX_FUTURE_MS && age <= VOUCHER_REDEEM_MAX_AGE_MS;
}

export async function callVoucherRpc(
  call: PromiseLike<{ data: unknown; error: { code?: string } | null }>
) {
  const { data, error } = await call;
  if (error) throwDbError(error);
  return rpcResult(data);
}

export function sessionFields(body: Record<string, unknown>) {
  return {
    sessionId: typeof body.session_id === "string" ? body.session_id : null,
    sessionName: typeof body.treatment_name === "string" ? body.treatment_name : null,
    remainingSessions: Number(body.remaining_sessions ?? 0),
    totalSessions: Number(body.session_count ?? 0),
  };
}

/**
 * restore_voucher returns only the session id. The restore has happened by
 * now, so a failed read leaves the name out and does not fail the request.
 */
export async function loadSessionName(sessionId: string): Promise<string | null> {
  const { data, error } = await getAdminClient()
    .from("voucher_sessions")
    .select("treatment_name")
    .eq("id", sessionId)
    .maybeSingle();
  return error ? null : (data?.treatment_name ?? null);
}

export interface PanelVoucherPrice {
  listAmount: number;
  paidAmount: number | null;
  sessions: {
    sessionId: string;
    position: number;
    sessionName: string;
    duration: number;
    listAmount: number;
    paidAmount: number | null;
    redeemed: boolean;
  }[];
}

const roundOrNull = (value: number | null) => (value === null ? null : Math.round(value));

/**
 * `listAmount` is the price before any discount code. `paidAmount` is null
 * when no order is linked (vouchers made by hand), never a guess. The session
 * amounts add up to the voucher amounts.
 */
export async function loadVoucherPaidAmount(code: string): Promise<PanelVoucherPrice | null> {
  const db = getAdminClient();
  const { data: voucher, error } = await db
    .from("voucher_overview")
    .select("id, list_amount, paid_amount")
    .eq("code", code)
    .maybeSingle();
  if (error) throwDbError(error);
  if (!voucher) return null;

  const sessions = await db
    .from("voucher_sessions")
    .select("id, position, treatment_name, duration, list_amount, paid_amount, redeemed_at")
    .eq("voucher_id", voucher.id)
    .order("position", { ascending: true });
  if (sessions.error) throwDbError(sessions.error);

  return {
    listAmount: voucher.list_amount,
    paidAmount: roundOrNull(voucher.paid_amount),
    sessions: (sessions.data ?? []).map((session) => ({
      sessionId: session.id,
      position: session.position,
      sessionName: session.treatment_name,
      duration: session.duration,
      listAmount: session.list_amount,
      paidAmount: roundOrNull(session.paid_amount),
      redeemed: session.redeemed_at !== null,
    })),
  };
}

/** Same refresh as a redemption made in the voucher admin. */
export function revalidateVoucherPages() {
  revalidateTag(DASHBOARD_STATS_CACHE_TAG, "max");
  revalidatePath("/admin/dashboard", "page");
  revalidatePath("/admin/vouchers", "page");
  revalidatePath("/admin/purchases", "page");
  revalidatePath("/review/[id]", "page");
}
