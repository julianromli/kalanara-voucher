import { emailFieldProblem } from "@/lib/email-address";
import { normalizePhoneInput } from "@/lib/checkout/client";
import {
  CHECKOUT_MESSAGE_MAX_LENGTH,
  CHECKOUT_NAME_MAX_LENGTH,
  exceedsLength,
} from "@/lib/checkout/limits";
import { parsePhone } from "@/lib/phone";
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

function nameLengthProblem(value: unknown) {
  return exceedsLength(String(value ?? "").trim(), CHECKOUT_NAME_MAX_LENGTH)
    ? `Nama maksimal ${CHECKOUT_NAME_MAX_LENGTH} karakter`
    : true;
}

// Digits with the usual separators only, so typos are not silently dropped.
const PHONE_CHARACTERS = /^\+?[\d\s.-]+$/;

export const customerNameRules = {
  required: "Nama lengkap wajib diisi",
  validate: nameLengthProblem,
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
    validate: (value: unknown) => {
      const phone = String(value ?? "");
      if (!requiredMessage || !phone) return true;
      const parsed = PHONE_CHARACTERS.test(phone) ? parsePhone(phone) : null;
      // A foreign number needs its "+", so a mistyped number is not taken for one.
      const accepted = parsed !== null && (parsed.startsWith("62") || phone.trim().startsWith("+"));
      return accepted || "Gunakan format 08xxxxxxxx atau +62xxxxxxxx";
    },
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
        : nameLengthProblem(value),
  };
}

export const senderMessageRules = {
  validate: (value: unknown) =>
    exceedsLength(String(value ?? "").trim(), CHECKOUT_MESSAGE_MAX_LENGTH)
      ? `Pesan maksimal ${CHECKOUT_MESSAGE_MAX_LENGTH} karakter`
      : true,
};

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
