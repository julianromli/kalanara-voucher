import { VOUCHER_STATUSES, type VoucherStatus } from "@/lib/vouchers/status";

/** Client-safe shapes and copy for the admin voucher screens. */

export const VOUCHER_ADMIN_FILTERS = ["ALL", ...VOUCHER_STATUSES, "ARCHIVED"] as const;

/** Limit of vouchers.void_reason and order_status_events.reason. */
export const REASON_MAX_LENGTH = 200;

export interface AdminActionResult {
  success: boolean;
  message: string;
}

export interface VoucherAdminSummary {
  active: number;
  redeemed: number;
  expired: number;
  voided: number;
  archived: number;
}

export interface VoucherAdminListRow {
  id: string;
  code: string;
  recipient_name: string;
  recipient_email: string | null;
  expiry_date: string;
  is_redeemed: boolean;
  status: VoucherStatus;
  /** Face value before any discount code. */
  amount: number;
  paid_amount: number | null;
  service_name: string;
  service_duration: number;
  session_count: number;
  redeemed_session_count: number;
  voided_at: string | null;
  void_reason: string | null;
  archived_at: string | null;
  order_id: string | null;
}

export interface VoucherAdminSession {
  id: string;
  position: number;
  name: string;
  duration: number;
  redeemedAt: string | null;
  redeemedBy: string | null;
}

export interface VoucherHistoryEntry {
  id: string;
  eventType: string;
  occurredAt: string;
  source: string;
  actorName: string;
  reason: string | null;
  receiptKey: string | null;
  oldExpiryDate: string | null;
  newExpiryDate: string | null;
  sessionPosition: number | null;
  sessionName: string | null;
}

export interface VoucherAdminDetail {
  sessions: VoucherAdminSession[];
  history: VoucherHistoryEntry[];
}

export function isBundle(voucher: { session_count?: number | null }): boolean {
  return (voucher.session_count ?? 1) > 1;
}

/** "1/3 sesi" */
export function sessionProgress(redeemed: number, total: number): string {
  return `${redeemed}/${total} sesi`;
}

const EVENT_LABELS: Record<string, string> = {
  issued: "Voucher terbit",
  redeemed: "Ditukarkan",
  restored: "Penukaran dibatalkan",
  extended: "Masa berlaku diperpanjang",
  voided: "Dibatalkan",
  archived: "Diarsipkan",
  unarchived: "Dikeluarkan dari arsip",
  email_changed: "Email penerima diubah",
};

const SOURCE_LABELS: Record<string, string> = {
  admin: "Admin",
  panel: "Panel kasir",
  system: "Sistem",
  refund: "Refund",
  legacy: "Sistem",
  migration: "Data lama",
};

export function voucherEventLabel(eventType: string): string {
  return EVENT_LABELS[eventType] ?? "Perubahan voucher";
}

export function voucherSourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? "Sistem";
}

/** Where an admin finds this voucher, also when it is archived. */
export function adminVoucherPath(voucher: { code: string; archived_at?: string | null }): string {
  const path = `/admin/vouchers?query=${encodeURIComponent(voucher.code)}`;
  return voucher.archived_at ? `${path}&status=ARCHIVED` : path;
}
