/**
 * Digits only, with Indonesia's country code: 0812…, +62 812… and 812… all
 * become 62812…. Numbers with another country code keep their digits. This
 * is the form orders, discount limits, buyers, wa.me links and Meta use.
 * Member phones add stricter rules on top (lib/membership/phone.ts).
 */
export function normalizeIndonesianPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");

  if (digits.startsWith("62")) {
    return digits;
  }

  if (digits.startsWith("0")) {
    return `62${digits.slice(1)}`;
  }

  if (digits.startsWith("8")) {
    return `62${digits}`;
  }

  return digits;
}

/**
 * Same rule as public.is_valid_phone: 62 plus 8-13 digits for Indonesia,
 * 8-15 digits (E.164) for other countries. Expects normalized digits.
 */
export function isValidPhone(phone: string | null | undefined): boolean {
  if (!phone) return false;
  return phone.startsWith("62")
    ? /^62[0-9]{8,13}$/.test(phone)
    : /^[1-9][0-9]{7,14}$/.test(phone);
}

/** The normalized digits of a typed phone number, or null when invalid. */
export function parsePhone(phone: string | null | undefined): string | null {
  const normalized = normalizeIndonesianPhone(phone ?? "");
  return isValidPhone(normalized) ? normalized : null;
}

/**
 * The key stored in customers.phone. Same rule as public.customer_phone_key:
 * normalizeIndonesianPhone plus the 0062… and 620… forms.
 */
export function customerPhoneKey(phone: string | null | undefined): string {
  let digits = (phone ?? "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  return digits.startsWith("620")
    ? `62${digits.slice(3)}`
    : normalizeIndonesianPhone(digits);
}
