import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PUBLIC_SERVICES_CACHE_TAG } from "@/lib/cache-tags";
import { loadCatalogService, loadCatalogServices } from "@/lib/catalog/catalogData";
import type { CatalogService } from "@/lib/catalog/types";
import type { Database } from "@/lib/database.types";
import { getAdminClient } from "@/lib/supabase/admin";
import type { Service } from "@/lib/types";
import type { CartPriceUpdate } from "@/store/cart-store";
import { resolveServiceImageUrl } from "@/lib/utils/serviceImages";

export type ServiceWithCategory = CatalogService;

/** Postgres invalid_text_representation, e.g. a non-UUID id in the URL. */
const PG_INVALID_TEXT_REPRESENTATION = "22P02";

export async function loadActivePublicServices(
  supabase: SupabaseClient<Database>
): Promise<ServiceWithCategory[]> {
  return loadCatalogServices(supabase, { activeOnly: true });
}

/**
 * One active service for the public voucher page (metadata and page share
 * this cached read). Returns null for an unknown, inactive or malformed id.
 */
export async function getPublicServiceById(
  id: string
): Promise<ServiceWithCategory | null> {
  "use cache";
  // Promotions start and end on the clock, with no write to revalidate on.
  cacheLife("minutes");
  cacheTag(PUBLIC_SERVICES_CACHE_TAG);

  try {
    return await loadCatalogService(getAdminClient(), id, { activeOnly: true });
  } catch (error) {
    if ((error as { code?: string } | null)?.code === PG_INVALID_TEXT_REPRESENTATION) {
      return null;
    }
    throw error;
  }
}

/** Database service row (with its category) to the storefront `Service` model. */
export function toService(service: ServiceWithCategory): Service {
  return {
    id: service.id,
    name: service.name,
    description: service.description ?? "",
    duration: service.duration,
    price: service.price,
    category: service.category_relation
      ? {
          id: service.category_relation.id,
          slug: service.category_relation.slug,
          name: service.category_relation.name,
          isActive: service.category_relation.is_active,
        }
      : {
          id: service.category_id ?? "",
          slug: "",
          name: "Layanan",
          isActive: true,
        },
    image: resolveServiceImageUrl(service.image_url),
    ...(service.kind
      ? {
          kind: service.kind === "bundle" ? ("bundle" as const) : ("single" as const),
          basePrice: service.base_price,
          compareAtPrice: service.compare_at_price ?? null,
          promotion: service.promotion
            ? {
                id: service.promotion.id,
                name: service.promotion.name,
                endsAt: service.promotion.ends_at,
              }
            : null,
          location: service.location_name ?? null,
          sessionCount: service.session_count ?? 1,
          components: (service.components ?? []).map((component) => ({
            name: component.name,
            quantity: component.quantity,
            duration: component.resolved_duration,
          })),
        }
      : {}),
  };
}

/** Uncached prices of every active service, for the cart checkout. */
export async function loadCurrentCartPrices(): Promise<CartPriceUpdate[]> {
  const { data, error } = await getAdminClient()
    .from("service_catalog")
    .select("id, price, base_price, promotion_ends_at")
    .eq("is_active", true);
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id,
    price: row.price,
    ...(row.promotion_ends_at
      ? { basePrice: row.base_price, promotionEndsAt: row.promotion_ends_at }
      : {}),
  }));
}
