import type { ServiceCategory } from "@/lib/database.types";

/** Same rule as service_catalog.compare_at_price. */
export function compareAtPrice(
  price: number,
  basePrice: number,
  listPrice: number | null | undefined
): number | null {
  const reference = Math.max(basePrice, listPrice ?? 0);
  return reference > price ? reference : null;
}

export function totalSessions(components: readonly { quantity: number }[]): number {
  return components.reduce((sum, component) => sum + component.quantity, 0);
}

/**
 * The deprecated `services.category` enum is never read or written. The row
 * type still requires it, so it is derived in memory like the database
 * trigger sync_service_category_id_from_legacy does.
 */
export function legacyCategoryFor(kind: string, slug?: string | null): ServiceCategory {
  if (kind === "bundle" || /package|bundle/i.test(slug ?? "")) return "PACKAGE";
  if (slug === "facial") return "FACIAL";
  if (slug === "body-treatment") return "BODY_TREATMENT";
  return "MASSAGE";
}
