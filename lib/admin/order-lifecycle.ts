import type { PaymentStatus } from "@/lib/database.types";

/** Client-safe rules for admin order actions. The database enforces them. */

export const ORDER_ADMIN_FILTERS = [
  "ALL",
  "PENDING",
  "COMPLETED",
  "FAILED",
  "REFUNDED",
  "ARCHIVED",
] as const;

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  PENDING: "Menunggu",
  COMPLETED: "Lunas",
  FAILED: "Gagal",
  REFUNDED: "Dikembalikan",
};

interface OrderState {
  payment_status: PaymentStatus;
  expired_at?: string | null;
}

export function isOrderExpired(order: OrderState): boolean {
  return order.payment_status === "FAILED" && Boolean(order.expired_at);
}

/** A payment that arrives after expiry still completes the order. */
export function canMarkOrderPaid(order: OrderState): boolean {
  return order.payment_status === "PENDING" || isOrderExpired(order);
}

/** Paid and refunded orders are archived; only unpaid ones can be deleted. */
export function isPaidOrder(order: OrderState): boolean {
  return order.payment_status === "COMPLETED" || order.payment_status === "REFUNDED";
}

export interface OrderStatusEvent {
  id: string;
  fromStatus: PaymentStatus | null;
  toStatus: PaymentStatus;
  source: string;
  actorName: string | null;
  reason: string | null;
  createdAt: string;
}

const SOURCE_LABELS: Record<string, string> = {
  gateway: "Penyedia pembayaran",
  admin: "Admin",
  expiry: "Kedaluwarsa otomatis",
  checkout: "Checkout",
  system: "Sistem",
};

export function orderSourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? "Sistem";
}
