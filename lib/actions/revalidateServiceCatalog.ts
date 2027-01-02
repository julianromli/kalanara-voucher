import "server-only";

import { revalidatePath, revalidateTag } from "next/cache";
import {
  DASHBOARD_STATS_CACHE_TAG,
  PUBLIC_SERVICES_CACHE_TAG,
} from "@/lib/cache-tags";

/**
 * `immediate` drops cached prices at once, so the next visitor never sees the
 * old price after an admin edit. Route handlers keep the background refresh.
 */
export function revalidateServiceCatalogData({ immediate = false }: { immediate?: boolean } = {}) {
  revalidateTag(DASHBOARD_STATS_CACHE_TAG, "max");
  revalidateTag(PUBLIC_SERVICES_CACHE_TAG, immediate ? { expire: 0 } : "max");
  revalidatePath("/", "page");
  revalidatePath("/admin/services", "page");
  revalidatePath("/admin/promotions", "page");
  revalidatePath("/checkout/[id]", "page");
  revalidatePath("/voucher/[id]", "page");
}
