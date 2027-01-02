import type { PromotionStatus } from "@/lib/catalog/types";

/** Asia/Jakarta is UTC+7 all year. */
const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000;

export const PROMOTION_STATUS_LABELS: Record<PromotionStatus, string> = {
  running: "Berlangsung",
  scheduled: "Terjadwal",
  ended: "Selesai",
  inactive: "Nonaktif",
};

export function promotionStatus(
  promotion: { is_active: boolean; starts_at: string; ends_at: string },
  now: number = Date.now()
): PromotionStatus {
  if (!promotion.is_active) return "inactive";
  if (now < Date.parse(promotion.starts_at)) return "scheduled";
  return now < Date.parse(promotion.ends_at) ? "running" : "ended";
}

/** Instant to a Jakarta wall-clock `YYYY-MM-DDTHH:mm`. */
export function toJakartaInput(value: string | number): string {
  const time = typeof value === "number" ? value : Date.parse(value);
  if (Number.isNaN(time)) return "";
  return new Date(time + JAKARTA_OFFSET_MS).toISOString().slice(0, 16);
}

/** Jakarta wall-clock `YYYY-MM-DDTHH:mm` to an ISO instant. */
export function fromJakartaInput(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const time = Date.parse(`${value}:00+07:00`);
  if (Number.isNaN(time)) return null;
  const iso = new Date(time).toISOString();
  // Reject dates the parser rolled over, such as 31 February.
  return toJakartaInput(iso) === value ? iso : null;
}

const JAKARTA_FORMAT = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function formatJakartaDateTime(value: string): string {
  return `${JAKARTA_FORMAT.format(new Date(value))} WIB`;
}

/** Sale price after a percentage off; null when no valid price results. */
export function discountedPrice(basePrice: number, percent: number): number | null {
  if (!Number.isFinite(percent) || percent <= 0 || percent >= 100) return null;
  const price = Math.round((basePrice * (100 - percent)) / 100);
  return price > 0 && price < basePrice ? price : null;
}

export function discountPercent(basePrice: number, salePrice: number): number {
  return basePrice > 0 ? Math.round(((basePrice - salePrice) / basePrice) * 100) : 0;
}
