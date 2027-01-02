import type { Database, Service as ServiceRow } from "@/lib/database.types";

type Tables = Database["public"]["Tables"];

export type ServiceCategoryRelation = Tables["service_categories"]["Row"];
export type ServiceLocation = Pick<Tables["service_locations"]["Row"], "id" | "name" | "sort_order">;

export interface ActivePromotion {
  id: string;
  name: string;
  ends_at: string;
}

/** One line of a bundle, as stored plus the resolved values. */
export interface BundleComponent {
  component_id: string | null;
  label: string | null;
  quantity: number;
  /** Stored override; null inherits from the treatment. */
  duration: number | null;
  /** Stored override; null inherits from the treatment. */
  unit_value: number | null;
  name: string;
  /** Duration of one session when known. */
  resolved_duration: number | null;
}

/**
 * A service row with the price in effect at read time. `price` and
 * `active_promotion_id` come from the service_catalog view.
 */
export type CatalogService = ServiceRow & {
  category_relation: ServiceCategoryRelation | null;
  compare_at_price: number | null;
  promotion: ActivePromotion | null;
  location_name: string | null;
  session_count: number;
  components: BundleComponent[];
};

export interface BundleComponentInput {
  component_id: string | null;
  label: string | null;
  quantity: number;
  duration: number | null;
  unit_value: number | null;
}

export interface ServiceInput {
  name: string;
  description: string | null;
  duration: number;
  base_price: number;
  list_price: number | null;
  category_id: string;
  location_id: string | null;
  image_url?: string | null;
  /** Empty for a single service. Omit on update to keep the contents. */
  components?: BundleComponentInput[];
}

export type ServiceUpdateInput = Partial<ServiceInput>;

/** Errors travel as values: Next.js hides thrown messages in production. */
export type CatalogResult<T> = { ok: true; data: T } | { ok: false; error: string };

export interface PromotionPrice {
  service_id: string;
  sale_price: number;
}

export type PromotionStatus = "running" | "scheduled" | "ended" | "inactive";

export interface AdminPromotion {
  id: string;
  name: string;
  starts_at: string;
  ends_at: string;
  is_active: boolean;
  status: PromotionStatus;
  prices: PromotionPrice[];
}

export interface PromotionService {
  id: string;
  name: string;
  kind: string;
  duration: number;
  base_price: number;
  is_active: boolean;
  category_name: string;
}

export interface PromotionInput {
  name: string;
  /** ISO timestamps with an offset. */
  starts_at: string;
  ends_at: string;
  is_active: boolean;
  prices: PromotionPrice[];
}
