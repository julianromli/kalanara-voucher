/** Client-safe rules for voucher reviews. submit_voucher_review enforces them. */

export const REVIEW_NAME_MAX_LENGTH = 80;
export const REVIEW_COMMENT_MAX_LENGTH = 1000;
export const ANONYMOUS_REVIEWER = "Tamu Anonim";

export type ReviewEligibility = "open" | "not_redeemed" | "already_reviewed";

export const REVIEW_FAILURE_MESSAGES: Record<string, string> = {
  not_found: "Voucher tidak ditemukan.",
  not_redeemed: "Ulasan baru bisa ditulis setelah voucher dipakai.",
  already_reviewed: "Voucher ini sudah pernah diberi ulasan. Terima kasih!",
  invalid: `Periksa lagi isian Anda: pilih 1 sampai 5 bintang, nama maksimal ${REVIEW_NAME_MAX_LENGTH} karakter, dan cerita maksimal ${REVIEW_COMMENT_MAX_LENGTH} karakter.`,
};
