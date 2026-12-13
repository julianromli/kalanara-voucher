import { emailFieldProblem } from "@/lib/email-address";
import { normalizePhoneInput, PHONE_PATTERN } from "@/lib/checkout/client";
import { SendTo } from "@/lib/types";

/**
 * Validation rules shared by the single-voucher and cart checkout forms.
 * Each one is passed straight to react-hook-form's `register(name, rules)`.
 */

function trimString(value: unknown) {
  return typeof value === "string" ? value.trim() : value;
}

function normalizePhone(value: unknown) {
  return typeof value === "string" ? normalizePhoneInput(value) : value;
}

export const customerNameRules = {
  required: "Nama lengkap wajib diisi",
  setValueAs: trimString,
};

export const customerEmailRules = {
  required: "Email wajib diisi",
  validate: (value: unknown) => emailFieldProblem(value) ?? true,
  setValueAs: trimString,
};

/** `requiredMessage` false: the field is optional and not format-checked. */
export function phoneRules(requiredMessage: string | false) {
  return {
    required: requiredMessage,
    pattern: requiredMessage
      ? {
          value: PHONE_PATTERN,
          message: "Gunakan format 08xxxxxxxx atau +62xxxxxxxx",
        }
      : undefined,
    setValueAs: normalizePhone,
  };
}

export const customerPhoneRules = phoneRules("Nomor WhatsApp wajib diisi");

export function recipientPhoneRules(required: boolean) {
  return phoneRules(required ? "Nomor WhatsApp penerima wajib diisi" : false);
}

export function recipientNameRules(sendTo: SendTo) {
  return {
    validate: (value: unknown) =>
      sendTo === SendTo.RECIPIENT && !String(value ?? "").trim()
        ? "Nama penerima wajib diisi"
        : true,
  };
}

export function recipientEmailRules(required: boolean) {
  return {
    required: required ? "Email penerima wajib diisi" : false,
    validate: (value: unknown) =>
      required ? emailFieldProblem(value) ?? true : true,
    setValueAs: trimString,
  };
}

/** The buyer fields of a checkout request, trimmed and normalized. */
export function customerRequestFields(data: {
  customerName: string;
  customerEmail: string;
  customerPhone: string;
}) {
  return {
    customerName: data.customerName.trim(),
    customerEmail: data.customerEmail.trim(),
    customerPhone: normalizePhoneInput(data.customerPhone),
  };
}
