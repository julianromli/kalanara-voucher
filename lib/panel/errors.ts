// Stable error codes of the panel API (/api/panel/*). The panel worker
// branches on `code`; `message` is Indonesian text a cashier can read.
// Never put database error text in a message.

export const PANEL_ERRORS = {
  unauthorized: { status: 401, message: "Permintaan panel tidak sah." },
  service_unavailable: { status: 503, message: "API panel belum dikonfigurasi." },
  rate_limited: { status: 429, message: "Terlalu banyak permintaan. Coba lagi sebentar." },
  payload_too_large: { status: 413, message: "Isi permintaan terlalu besar." },
  invalid_request: { status: 400, message: "Data permintaan tidak valid." },
  invalid_phone: { status: 400, message: "Nomor HP tidak valid." },
  idempotency_key_required: {
    status: 400,
    message: "Header Idempotency-Key wajib untuk perubahan data.",
  },
  idempotency_key_reused: {
    status: 409,
    message: "Idempotency-Key ini sudah dipakai untuk permintaan lain.",
  },
  admin_required: { status: 403, message: "Hanya admin yang boleh melakukan ini." },
  staging_write_forbidden: {
    status: 403,
    message: "Kunci staging hanya boleh mengubah member uji.",
  },
  member_not_found: { status: 404, message: "Member tidak ditemukan." },
  stamp_not_found: { status: 404, message: "Stamp tidak ditemukan." },
  claim_not_found: { status: 404, message: "Tukar hadiah tidak ditemukan." },
  receipt_not_found: { status: 404, message: "Nota ini belum pernah memberi stamp." },
  member_exists: { status: 409, message: "Nomor HP ini sudah terdaftar sebagai member." },
  phone_taken: { status: 409, message: "Nomor HP ini sudah dipakai member lain." },
  invalid_service: { status: 422, message: "Layanan tidak ditemukan atau tidak aktif." },
  receipt_conflict: { status: 409, message: "Nota ini sudah dipakai untuk member lain." },
  reward_not_reached: { status: 409, message: "Stamp belum cukup untuk hadiah ini." },
  reward_not_configured: { status: 409, message: "Hadiah untuk milestone ini belum diatur." },
  reward_changed: {
    status: 409,
    message: "Hadiah sudah diganti. Muat ulang kartu member lalu coba lagi.",
  },
  reward_already_claimed: { status: 409, message: "Hadiah ini sudah ditukar." },
  birthday_not_in_window: {
    status: 409,
    message: "Belum masuk periode diskon ulang tahun.",
  },
  birthday_already_redeemed: {
    status: 409,
    message: "Diskon ulang tahun tahun ini sudah dipakai.",
  },
  already_voided: { status: 409, message: "Sudah dibatalkan sebelumnya." },
  correction_reason_required: {
    status: 422,
    message: "Sudah lewat 5 menit. Pembatalan butuh alasan.",
  },
  needs_confirm_claimed: {
    status: 409,
    message:
      "Ada hadiah yang sudah ditukar dari stamp ini. Kirim confirmClaimed: true untuk tetap membatalkan.",
  },
  claim_void_window_passed: {
    status: 409,
    message: "Tukar hadiah hanya bisa dibatalkan dalam 5 menit.",
  },
  voucher_not_found: { status: 404, message: "Kode voucher tidak ditemukan." },
  voucher_already_redeemed: { status: 409, message: "Voucher sudah pernah ditukarkan." },
  voucher_expired: { status: 409, message: "Voucher sudah kedaluwarsa." },
  voucher_redemption_mismatch: {
    status: 409,
    message: "Voucher ditukar lewat jalur lain, jadi tidak bisa dikembalikan dari nota ini.",
  },
  server_error: { status: 500, message: "Terjadi kesalahan di server voucher. Coba lagi." },
} as const satisfies Record<string, { status: number; message: string }>;

export type PanelErrorCode = keyof typeof PANEL_ERRORS;

export function panelErrorBody(code: PanelErrorCode, data?: unknown) {
  return {
    ok: false as const,
    code,
    message: PANEL_ERRORS[code].message,
    ...(data === undefined ? {} : { data }),
  };
}
