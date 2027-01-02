"use server";

import { AdminPermission } from "@/lib/auth/admin-rbac";
import {
  logAdminAudit,
  requireAdminPermission,
} from "@/lib/auth/admin-rbac-server";
import { getAdminClient } from "@/lib/supabase/admin";
import { revalidateServiceCatalogData } from "@/lib/actions/revalidateServiceCatalog";
import { loadCatalogService, loadCatalogServices } from "@/lib/catalog/catalogData";
import type {
  BundleComponentInput,
  CatalogResult,
  CatalogService,
  ServiceInput,
  ServiceLocation,
  ServiceUpdateInput,
} from "@/lib/catalog/types";
import {
  CATALOG_ERRORS,
  catalogErrorMessage,
  checkListPrice,
  validateLocationName,
  validateServiceInput,
  validateServiceUpdate,
} from "@/lib/catalog/validation";
import type { ServiceUpdate } from "@/lib/database.types";
import { hasServiceImage } from "@/lib/utils/serviceImages";

export type ServiceWithCategory = CatalogService;
export type ServiceActionResult = CatalogResult<CatalogService>;

type Client = ReturnType<typeof getAdminClient>;

const MISSING_IMAGE = "Gambar layanan wajib diunggah sebelum layanan disimpan.";
const LOCATION_SELECT = "id, name, sort_order";

const failure = (error: string): { ok: false; error: string } => ({ ok: false, error });

function dbFailure(context: string, error: unknown, fallback: string) {
  console.error(context, error);
  return failure(catalogErrorMessage(error, fallback));
}

function revalidateCatalog() {
  revalidateServiceCatalogData({ immediate: true });
}

/** Checks what save_service_components would reject, before anything is written. */
async function findBundleProblem(
  supabase: Client,
  serviceId: string | null,
  components: BundleComponentInput[]
): Promise<string | null> {
  if (components.length === 0) return null;

  const ids = [...new Set(components.flatMap((c) => (c.component_id ? [c.component_id] : [])))];
  if (serviceId && ids.includes(serviceId)) {
    return "Bundle tidak bisa berisi layanan itu sendiri.";
  }

  if (serviceId) {
    const { count, error } = await supabase
      .from("service_components")
      .select("id", { count: "exact", head: true })
      .eq("component_id", serviceId);
    if (error) throw error;
    if ((count ?? 0) > 0) return CATALOG_ERRORS.usedInBundle;
  }

  if (ids.length > 0) {
    const { data, error } = await supabase.from("services").select("id, kind").in("id", ids);
    if (error) throw error;
    if ((data ?? []).length !== ids.length) return "Perawatan di dalam bundle tidak ditemukan.";
    if (data.some((row) => row.kind !== "single")) return CATALOG_ERRORS.componentNotSingle;
  }
  return null;
}

function sameComponents(a: BundleComponentInput[], b: BundleComponentInput[]) {
  return (
    a.length === b.length &&
    a.every(
      (c, i) =>
        c.component_id === b[i].component_id &&
        c.label === b[i].label &&
        c.quantity === b[i].quantity &&
        c.duration === b[i].duration &&
        c.unit_value === b[i].unit_value
    )
  );
}

async function saveComponents(supabase: Client, id: string, components: BundleComponentInput[]) {
  const { error } = await supabase.rpc("save_service_components", {
    p_service_id: id,
    p_components: components.map((c) => ({ ...c })),
  });
  return error;
}

async function loadSaved(supabase: Client, id: string, fallback: string): Promise<ServiceActionResult> {
  try {
    const saved = await loadCatalogService(supabase, id).catch(() => loadCatalogService(supabase, id));
    return saved ? { ok: true, data: saved } : failure(fallback);
  } catch (error) {
    return dbFailure("Error loading saved service:", error, fallback);
  }
}

export async function getAllServices(): Promise<ServiceWithCategory[]> {
  await requireAdminPermission(AdminPermission.SERVICES_MANAGE);

  try {
    return await loadCatalogServices(getAdminClient());
  } catch (error) {
    console.error("Error fetching all services:", error);
    return [];
  }
}

/**
 * Public, uncached read for checkout: `price` is the price in effect now.
 * Inactive services are hidden; admins read them through getAllServices.
 */
export async function getServiceById(id: string): Promise<ServiceWithCategory | null> {
  try {
    return await loadCatalogService(getAdminClient(), id, { activeOnly: true });
  } catch (error) {
    console.error("Error fetching service:", error);
    return null;
  }
}

export async function createService(service: ServiceInput): Promise<ServiceActionResult> {
  const access = await requireAdminPermission(AdminPermission.SERVICES_CREATE);
  const parsed = validateServiceInput(service);
  if (!parsed.ok) return parsed;
  const { components = [], ...fields } = parsed.data;
  if (!hasServiceImage(fields.image_url)) return failure(MISSING_IMAGE);

  const fallback = "Gagal membuat layanan.";
  const supabase = getAdminClient();
  try {
    const problem = await findBundleProblem(supabase, null, components);
    if (problem) return failure(problem);
  } catch (error) {
    return dbFailure("Error checking bundle contents:", error, CATALOG_ERRORS.invalidBundle);
  }

  // `price` is required by the insert type; the database derives it from base_price.
  const { data, error } = await supabase
    .from("services")
    .insert({ ...fields, price: fields.base_price })
    .select("id, name")
    .single();

  if (error) return dbFailure("Error creating service:", error, fallback);

  if (components.length > 0) {
    const componentError = await saveComponents(supabase, data.id, components);
    if (componentError) {
      // Never leave a bundle on sale as a single treatment.
      const { error: cleanupError } = await supabase.from("services").delete().eq("id", data.id);
      if (cleanupError) {
        console.error("Error removing incomplete service:", cleanupError);
        await supabase.from("services").update({ is_active: false }).eq("id", data.id);
        revalidateCatalog();
      }
      return dbFailure("Error saving bundle contents:", componentError, CATALOG_ERRORS.invalidBundle);
    }
  }

  logAdminAudit(access, {
    action: "service.create",
    target: data.id,
    details: { name: data.name, basePrice: fields.base_price },
  });

  revalidateCatalog();
  return loadSaved(supabase, data.id, "Layanan tersimpan, tetapi gagal dimuat ulang. Muat ulang halaman.");
}

export async function updateService(
  id: string,
  updates: ServiceUpdateInput
): Promise<ServiceActionResult> {
  const access = await requireAdminPermission(AdminPermission.SERVICES_MANAGE);
  const parsed = validateServiceUpdate(updates);
  if (!parsed.ok) return parsed;
  const { components, ...fields } = parsed.data;

  const fallback = "Gagal memperbarui layanan.";
  const supabase = getAdminClient();
  let existing: CatalogService | null;
  try {
    existing = await loadCatalogService(supabase, id);
  } catch (error) {
    return dbFailure("Error fetching existing service:", error, fallback);
  }
  if (!existing) return failure(CATALOG_ERRORS.serviceNotFound);

  const nextImageUrl = "image_url" in fields ? fields.image_url ?? null : existing.image_url;
  if (nextImageUrl !== (existing.image_url ?? null)) {
    await requireAdminPermission(AdminPermission.SERVICE_IMAGES_MANAGE);
  }
  if (!hasServiceImage(nextImageUrl)) return failure(MISSING_IMAGE);

  const basePrice = fields.base_price ?? existing.base_price;
  const listPrice = fields.list_price !== undefined ? fields.list_price : existing.list_price;
  if (basePrice !== existing.base_price || listPrice !== existing.list_price) {
    const problem = checkListPrice(basePrice, listPrice);
    if (problem) return failure(problem);
  }

  const nextComponents =
    components && !sameComponents(components, existing.components) ? components : null;
  if (nextComponents) {
    try {
      const problem = await findBundleProblem(supabase, id, nextComponents);
      if (problem) return failure(problem);
    } catch (error) {
      return dbFailure("Error checking bundle contents:", error, CATALOG_ERRORS.invalidBundle);
    }
  }

  const keys = Object.keys(fields) as (keyof typeof fields)[];
  if (keys.length > 0) {
    const { error } = await supabase.from("services").update(fields).eq("id", id);
    if (error) return dbFailure("Error updating service:", error, fallback);
  }

  if (nextComponents) {
    const componentError = await saveComponents(supabase, id, nextComponents);
    if (componentError) {
      if (keys.length > 0) {
        const previous = existing;
        const rollback = Object.fromEntries(keys.map((key) => [key, previous[key]])) as ServiceUpdate;
        const { error: rollbackError } = await supabase.from("services").update(rollback).eq("id", id);
        if (rollbackError) {
          console.error("Error restoring service after failed bundle save:", rollbackError);
          revalidateCatalog();
        }
      }
      return dbFailure("Error saving bundle contents:", componentError, CATALOG_ERRORS.invalidBundle);
    }
  }

  logAdminAudit(access, {
    action: "service.update",
    target: id,
    details: { name: fields.name ?? existing.name, basePrice },
  });

  revalidateCatalog();
  return loadSaved(supabase, id, "Layanan tersimpan, tetapi gagal dimuat ulang. Muat ulang halaman.");
}

export async function setServiceActiveState(
  id: string,
  isActive: boolean
): Promise<ServiceActionResult> {
  const access = await requireAdminPermission(AdminPermission.SERVICES_MANAGE);
  const fallback = "Gagal mengubah status layanan.";
  if (typeof isActive !== "boolean") return failure(fallback);

  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from("services")
    .update({ is_active: isActive })
    .eq("id", id)
    .select("id, name")
    .single();

  if (error) return dbFailure("Error updating service active state:", error, fallback);

  logAdminAudit(access, {
    action: isActive ? "service.activate" : "service.deactivate",
    target: data.id,
    details: { name: data.name },
  });

  revalidateCatalog();
  return loadSaved(supabase, id, fallback);
}

export async function getServiceLocations(): Promise<ServiceLocation[]> {
  await requireAdminPermission(AdminPermission.SERVICES_MANAGE);

  const { data, error } = await getAdminClient()
    .from("service_locations")
    .select(LOCATION_SELECT)
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });

  if (error) {
    console.error("Error fetching service locations:", error);
    return [];
  }
  return data ?? [];
}

export async function createServiceLocation(name: string): Promise<CatalogResult<ServiceLocation>> {
  const access = await requireAdminPermission(AdminPermission.SERVICES_MANAGE);
  const parsed = validateLocationName(name);
  if (!parsed.ok) return parsed;

  const fallback = "Gagal menambahkan lokasi.";
  const supabase = getAdminClient();
  const { data: existing, error: readError } = await supabase
    .from("service_locations")
    .select(LOCATION_SELECT);
  if (readError) return dbFailure("Error fetching service locations:", readError, fallback);

  const locations = existing ?? [];
  if (locations.some((l) => l.name.trim().toLowerCase() === parsed.data.toLowerCase())) {
    return failure("Nama lokasi sudah digunakan.");
  }

  const { data, error } = await supabase
    .from("service_locations")
    .insert({
      name: parsed.data,
      sort_order: Math.max(0, ...locations.map((l) => l.sort_order)) + 1,
    })
    .select(LOCATION_SELECT)
    .single();
  if (error) return dbFailure("Error creating service location:", error, fallback);

  logAdminAudit(access, {
    action: "service_location.create",
    target: data.id,
    details: { name: data.name },
  });
  return { ok: true, data };
}
