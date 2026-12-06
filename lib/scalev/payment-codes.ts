import {
  isScalevPaymentMethod,
  isScalevVABankCode,
  type ScalevPaymentMethod,
  type ScalevPaymentSelection,
  type ScalevVABankCode,
} from "@/lib/scalev/types";

const VA_CODE_PREFIX = "va_";

export function vaBankFromScalevCode(code: string): ScalevVABankCode | null {
  const normalized = code.trim().toLowerCase();
  if (!normalized.startsWith(VA_CODE_PREFIX)) {
    return null;
  }

  const bank = normalized.slice(VA_CODE_PREFIX.length).toUpperCase();
  return isScalevVABankCode(bank) ? bank : null;
}

/**
 * Scalev lists virtual accounts as flat codes (va_bca, va_bni, ...). The
 * picker works with one "va" method plus a bank, so split them here.
 */
export function splitScalevPaymentCodes(codes: unknown): {
  paymentMethods: ScalevPaymentMethod[];
  vaBanks: ScalevVABankCode[];
} {
  const paymentMethods: ScalevPaymentMethod[] = [];
  const vaBanks: ScalevVABankCode[] = [];
  const addMethod = (method: ScalevPaymentMethod) => {
    if (!paymentMethods.includes(method)) {
      paymentMethods.push(method);
    }
  };

  for (const raw of Array.isArray(codes) ? codes : []) {
    if (typeof raw !== "string") {
      continue;
    }

    const code = raw.trim().toLowerCase();
    const bank = vaBankFromScalevCode(code);
    if (bank) {
      addMethod("va");
      if (!vaBanks.includes(bank)) {
        vaBanks.push(bank);
      }
    } else if (isScalevPaymentMethod(code)) {
      addMethod(code);
    }
  }

  return { paymentMethods, vaBanks };
}

/** The payment_method value Scalev's order-create expects for a selection. */
export function scalevOrderPaymentMethod(
  selection: ScalevPaymentSelection
): string {
  if (selection.paymentMethod === "va" && selection.subPaymentMethod) {
    return `${VA_CODE_PREFIX}${selection.subPaymentMethod.toLowerCase()}`;
  }

  return selection.paymentMethod;
}
