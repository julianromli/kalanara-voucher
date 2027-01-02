/**
 * Voucher status. The database owns the rule (public.voucher_status_at,
 * exposed as voucher_overview.status). Prefer that column when reading;
 * this mirror is for rows already in memory and for client rendering.
 */
export const VOUCHER_STATUSES = ["ACTIVE", "REDEEMED", "EXPIRED", "VOIDED"] as const;
export type VoucherStatus = (typeof VOUCHER_STATUSES)[number];

export const VOUCHER_STATUS_LABELS: Record<VoucherStatus, string> = {
  ACTIVE: "Aktif",
  REDEEMED: "Sudah dipakai",
  EXPIRED: "Kedaluwarsa",
  VOIDED: "Dibatalkan",
};

export function voucherStatus(
  voucher: { is_redeemed: boolean; voided_at?: string | null; expiry_date: string },
  now: number = Date.now()
): VoucherStatus {
  if (voucher.is_redeemed) return "REDEEMED";
  if (voucher.voided_at) return "VOIDED";
  return new Date(voucher.expiry_date).getTime() <= now ? "EXPIRED" : "ACTIVE";
}

export function isVoucherStatus(value: unknown): value is VoucherStatus {
  return VOUCHER_STATUSES.includes(value as VoucherStatus);
}

/** Reads the `status` field of a jsonb RPC result. */
export function rpcResult(data: unknown): { status: string } & Record<string, unknown> {
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const body = data as Record<string, unknown>;
    return { ...body, status: typeof body.status === "string" ? body.status : "" };
  }
  return { status: "" };
}
