/**
 * Matches the vouchers.chk_voucher_code_format database constraint. The
 * database generates codes (public.generate_voucher_code).
 */
export const VOUCHER_CODE_PATTERN = /^KSP-[0-9]{4}-[A-Z0-9]{8}$/;
