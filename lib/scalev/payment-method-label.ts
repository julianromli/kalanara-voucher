import {
  isScalevPaymentMethod,
  type ScalevPaymentMethod,
} from "@/lib/scalev/types";

const PAYMENT_METHOD_LABELS: Record<ScalevPaymentMethod, string> = {
  qris: "QRIS",
  invoice: "Transfer Bank (Invoice)",
  va: "Virtual Account",
  gopay: "GoPay",
  ovo: "OVO",
  dana: "DANA",
  shopeepay: "ShopeePay",
  linkaja: "LinkAja",
};

export function paymentMethodLabel(method?: string | null): string {
  const trimmed = method?.trim() ?? "";
  const normalized = trimmed.toLowerCase();
  if (!normalized) {
    return "QRIS";
  }

  if (isScalevPaymentMethod(normalized)) {
    return PAYMENT_METHOD_LABELS[normalized];
  }

  return trimmed;
}
