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
