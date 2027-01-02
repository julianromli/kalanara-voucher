import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { legacyCategoryFor } from "@/lib/catalog/pricing";
import type {
  BundleComponent,
  CatalogService,
  ServiceCategoryRelation,
} from "@/lib/catalog/types";
import type { Database, Service as ServiceRow } from "@/lib/database.types";

type Client = SupabaseClient<Database>;

/** Every column except the deprecated `category`. */
const SERVICE_COLUMNS =
  "id, name, description, duration, price, category_id, image_url, is_active, scalev_product_id, scalev_variant_id, scalev_variant_unique_id, scalev_sync_status, scalev_last_synced_at, created_at, updated_at, kind, base_price, list_price, active_promotion_id, location_id";

export const SERVICE_SELECT = `${SERVICE_COLUMNS}, category_relation:service_categories!category_id(*), components:service_components!service_components_bundle_id_fkey(component_id, label, quantity, duration, unit_value, sort_order, treatment:services!service_components_component_id_fkey(name, duration))`;

export const CATALOG_SELECT =
  "id, kind, base_price, price, is_active, compare_at_price, promotion_id, promotion_name, promotion_ends_at, location_id, location_name, session_count";

type CatalogRow = Pick<
  Database["public"]["Views"]["service_catalog"]["Row"],
  | "id"
  | "kind"
  | "base_price"
  | "price"
  | "is_active"
  | "compare_at_price"
  | "promotion_id"
  | "promotion_name"
  | "promotion_ends_at"
  | "location_id"
  | "location_name"
  | "session_count"
>;

type One<T> = T | T[] | null | undefined;

interface RawComponent {
  component_id: string | null;
  label: string | null;
  quantity: number;
  duration: number | null;
  unit_value: number | null;
  sort_order: number;
  treatment: One<{ name: string; duration: number }>;
}

type RawService = Omit<ServiceRow, "category"> & {
  category_relation: One<ServiceCategoryRelation>;
  components: RawComponent[] | null;
};

function one<T>(value: One<T>): T | null {
  return (Array.isArray(value) ? value[0] : value) ?? null;
}

function toComponent(raw: RawComponent): BundleComponent {
  const treatment = one(raw.treatment);
  return {
    component_id: raw.component_id,
    label: raw.label,
    quantity: raw.quantity,
    duration: raw.duration,
    unit_value: raw.unit_value,
    name: treatment?.name ?? raw.label ?? "",
    resolved_duration: raw.duration ?? treatment?.duration ?? null,
  };
}

function mergeService(raw: RawService, catalog: CatalogRow): CatalogService {
  const { category_relation, components, ...row } = raw;
  const category = one(category_relation);
  const promotion =
    catalog.promotion_id && catalog.promotion_name && catalog.promotion_ends_at
      ? { id: catalog.promotion_id, name: catalog.promotion_name, ends_at: catalog.promotion_ends_at }
      : null;

  return {
    ...row,
    category: legacyCategoryFor(catalog.kind, category?.slug),
    category_relation: category,
    kind: catalog.kind,
    base_price: catalog.base_price,
    price: catalog.price,
    is_active: catalog.is_active,
    active_promotion_id: catalog.promotion_id,
    location_id: catalog.location_id,
    compare_at_price: catalog.compare_at_price,
    promotion,
    location_name: catalog.location_name,
    session_count: catalog.session_count,
    components: [...(components ?? [])]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map(toComponent),
  };
}

/** Needs the service-role client: the view and bundle tables are private. */
export async function loadCatalogServices(
  supabase: Client,
  { activeOnly = false }: { activeOnly?: boolean } = {}
): Promise<CatalogService[]> {
  let services = supabase.from("services").select(SERVICE_SELECT);
  let catalog = supabase.from("service_catalog").select(CATALOG_SELECT);
  if (activeOnly) {
    services = services.eq("is_active", true);
    catalog = catalog.eq("is_active", true);
  }

  const [serviceResult, catalogResult] = await Promise.all([
    services.order("created_at", { ascending: true }),
    catalog,
  ]);
  if (serviceResult.error) throw serviceResult.error;
  if (catalogResult.error) throw catalogResult.error;

  const byId = new Map((catalogResult.data ?? []).map((row) => [row.id, row]));
  return ((serviceResult.data ?? []) as unknown as RawService[]).flatMap((raw) => {
    const entry = byId.get(raw.id);
    return entry ? [mergeService(raw, entry)] : [];
  });
}

export async function loadCatalogService(
  supabase: Client,
  id: string,
  { activeOnly = false }: { activeOnly?: boolean } = {}
): Promise<CatalogService | null> {
  let services = supabase.from("services").select(SERVICE_SELECT).eq("id", id);
  let catalog = supabase.from("service_catalog").select(CATALOG_SELECT).eq("id", id);
  if (activeOnly) {
    services = services.eq("is_active", true);
    catalog = catalog.eq("is_active", true);
  }

  const [serviceResult, catalogResult] = await Promise.all([
    services.maybeSingle(),
    catalog.maybeSingle(),
  ]);
  if (serviceResult.error) throw serviceResult.error;
  if (catalogResult.error) throw catalogResult.error;
  if (!serviceResult.data || !catalogResult.data) return null;

  return mergeService(serviceResult.data as unknown as RawService, catalogResult.data);
}
