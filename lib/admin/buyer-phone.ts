import { customerPhoneKey, normalizeIndonesianPhone } from "@/lib/phone";

/** Plain normalization. Customers are keyed by customerPhoneKey. */
export const normalizeBuyerPhone = normalizeIndonesianPhone;

export function formatBuyerPhone(phone: string) {
  const normalized = customerPhoneKey(phone);
  const local = normalized.startsWith("62") ? normalized.slice(2) : "";
  if (local.length < 9) {
    return phone.trim();
  }

  return `+62 ${local.slice(0, 3)} ${local.slice(3, 7)} ${local.slice(7)}`;
}

export function buyerPath(phone: string) {
  const normalized = customerPhoneKey(phone);
  return normalized ? `/admin/buyers/${normalized}` : "/admin/buyers";
}
