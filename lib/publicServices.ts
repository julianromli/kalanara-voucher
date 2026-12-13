import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PUBLIC_SERVICES_CACHE_TAG } from "@/lib/cache-tags";
import type { Database, Service as ServiceRow } from "@/lib/database.types";
import { getAdminClient } from "@/lib/supabase/admin";
import type { Service } from "@/lib/types";
import { resolveServiceImageUrl } from "@/lib/utils/serviceImages";

export type ServiceCategoryRelation =
  Database["public"]["Tables"]["service_categories"]["Row"];

export type ServiceWithCategory = ServiceRow & {
  category_relation: ServiceCategoryRelation | null;
};

const SERVICE_WITH_CATEGORY_SELECT =
  "*, category_relation:service_categories!category_id(*)";
/** Postgres invalid_text_representation, e.g. a non-UUID id in the URL. */
const PG_INVALID_TEXT_REPRESENTATION = "22P02";

export async function loadActivePublicServices(
  supabase: SupabaseClient<Database>
): Promise<ServiceWithCategory[]> {
  const { data, error } = await supabase
    .from("services")
    .select(SERVICE_WITH_CATEGORY_SELECT)
    .eq("is_active", true)
    .order("created_at", { ascending: true });

  if (error) {
    throw error;
  }

  return (data as ServiceWithCategory[]) || [];
}

/**
 * One active service for the public voucher page (metadata and page share
 * this cached read). Returns null for an unknown, inactive or malformed id.
 */
export async function getPublicServiceById(
  id: string
): Promise<ServiceWithCategory | null> {
  "use cache";
  cacheLife("hours");
  cacheTag(PUBLIC_SERVICES_CACHE_TAG);

  const { data, error } = await getAdminClient()
    .from("services")
    .select(SERVICE_WITH_CATEGORY_SELECT)
    .eq("id", id)
    .eq("is_active", true)
    .maybeSingle();

  if (error) {
    if (error.code === PG_INVALID_TEXT_REPRESENTATION) {
      return null;
    }
    throw error;
  }

  return (data as ServiceWithCategory | null) ?? null;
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
  };
}
