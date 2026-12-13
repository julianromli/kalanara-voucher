"use server";

import { AdminPermission } from "@/lib/auth/admin-rbac";
import {
  logAdminAudit,
  requireAdminPermission,
} from "@/lib/auth/admin-rbac-server";
import { createClient } from "@/lib/supabase/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { revalidateServiceCatalogData } from "@/lib/actions/revalidateServiceCatalog";
import type { ServiceInsert, ServiceUpdate } from "@/lib/database.types";
import type { ServiceCategoryRelation, ServiceWithCategory } from "@/lib/publicServices";
import { hasServiceImage } from "@/lib/utils/serviceImages";

export type { ServiceCategoryRelation, ServiceWithCategory };

const SERVICE_WITH_CATEGORY_SELECT =
  "*, category_relation:service_categories!category_id(*)";

function assertServiceImageConfigured(imageUrl: string | null | undefined) {
  if (!hasServiceImage(imageUrl)) {
    throw new Error("Gambar layanan wajib diunggah sebelum layanan disimpan.");
  }
}

async function requireServiceImageMutationPermissionIfNeeded(
  existingImageUrl: string | null,
  updates: ServiceUpdate
) {
  if (!("image_url" in updates)) {
    return;
  }

  const nextImageUrl = updates.image_url ?? null;

  if (nextImageUrl === (existingImageUrl ?? null)) {
    return;
  }

  await requireAdminPermission(AdminPermission.SERVICE_IMAGES_MANAGE);
}

async function getExistingServiceImageUrl(
  supabase: ReturnType<typeof getAdminClient>,
  id: string
) {
  const { data, error } = await supabase
    .from("services")
    .select("image_url")
    .eq("id", id)
    .single();

  if (error || !data) {
    if (error) {
      console.error("Error fetching existing service image:", error);
    }

    return null;
  }

  return data.image_url;
}

export async function getAllServices(): Promise<ServiceWithCategory[]> {
  await requireAdminPermission(AdminPermission.SERVICES_MANAGE);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("services")
    .select(SERVICE_WITH_CATEGORY_SELECT)
    .order("created_at", { ascending: true });

  if (error) {
    console.error("Error fetching all services:", error);
    return [];
  }

  return (data as ServiceWithCategory[]) || [];
}

export async function getServiceById(id: string): Promise<ServiceWithCategory | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("services")
    .select(SERVICE_WITH_CATEGORY_SELECT)
    .eq("id", id)
    .maybeSingle();

  if (error) {
    console.error("Error fetching service:", error);
    return null;
  }

  return data;
}

export async function createService(service: ServiceInsert): Promise<ServiceWithCategory | null> {
  const access = await requireAdminPermission(AdminPermission.SERVICES_CREATE);
  assertServiceImageConfigured(service.image_url);

  const { data, error } = await getAdminClient()
    .from("services")
    .insert(service)
    .select(SERVICE_WITH_CATEGORY_SELECT)
    .single();

  if (error) {
    console.error("Error creating service:", error);
    return null;
  }

  logAdminAudit(access, {
    action: "service.create",
    target: data.id,
    details: { name: data.name },
  });

  revalidateServiceCatalogData();
  return data as ServiceWithCategory;
}

export async function updateService(
  id: string,
  updates: ServiceUpdate
): Promise<ServiceWithCategory | null> {
  const access = await requireAdminPermission(AdminPermission.SERVICES_MANAGE);

  const supabase = getAdminClient();
  const existingImageUrl = await getExistingServiceImageUrl(supabase, id);
  await requireServiceImageMutationPermissionIfNeeded(existingImageUrl, updates);

  const nextImageUrl = "image_url" in updates ? updates.image_url : existingImageUrl;
  assertServiceImageConfigured(nextImageUrl);

  const { data, error } = await supabase
    .from("services")
    .update(updates)
    .eq("id", id)
    .select(SERVICE_WITH_CATEGORY_SELECT)
    .single();

  if (error) {
    console.error("Error updating service:", error);
    return null;
  }

  logAdminAudit(access, {
    action: "service.update",
    target: data.id,
    details: { name: data.name },
  });

  revalidateServiceCatalogData();
  return data as ServiceWithCategory;
}

export async function setServiceActiveState(
  id: string,
  isActive: boolean
): Promise<ServiceWithCategory | null> {
  const access = await requireAdminPermission(AdminPermission.SERVICES_MANAGE);

  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from("services")
    .update({ is_active: isActive })
    .eq("id", id)
    .select(SERVICE_WITH_CATEGORY_SELECT)
    .single();

  if (error) {
    console.error("Error updating service active state:", error);
    return null;
  }

  logAdminAudit(access, {
    action: isActive ? "service.activate" : "service.deactivate",
    target: data.id,
    details: { name: data.name },
  });

  revalidateServiceCatalogData();
  return data as ServiceWithCategory;
}
