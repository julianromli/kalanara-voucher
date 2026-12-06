import { vaBankFromScalevCode } from "@/lib/scalev/payment-codes";
import {
  isScalevPaymentMethod,
  type ScalevPaymentMethod,
  type ScalevVABankCode,
} from "@/lib/scalev/types";

const VA_BANK_LABELS: Record<ScalevVABankCode, string> = {
  BCA: "BCA",
  BNI: "BNI",
  BRI: "BRI",
  MANDIRI: "Mandiri",
  PERMATA: "Permata",
  BSI: "BSI",
  BJB: "BJB",
  CIMB: "CIMB Niaga",
  SAHABAT_SAMPOERNA: "Bank Sahabat Sampoerna",
  ARTAJASA: "Artajasa",
};

export function vaBankLabel(bank: ScalevVABankCode): string {
  return VA_BANK_LABELS[bank];
}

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

  const bank = vaBankFromScalevCode(normalized);
  if (bank) {
    return `${PAYMENT_METHOD_LABELS.va} ${vaBankLabel(bank)}`;
  }

  return trimmed;
}
