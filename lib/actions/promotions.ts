"use server";

import { revalidateServiceCatalogData } from "@/lib/actions/revalidateServiceCatalog";
import { AdminPermission } from "@/lib/auth/admin-rbac";
import { logAdminAudit, requireAdminPermission } from "@/lib/auth/admin-rbac-server";
import { promotionStatus } from "@/lib/catalog/promotions";
import type {
  AdminPromotion,
  CatalogResult,
  PromotionInput,
  PromotionPrice,
  PromotionService,
} from "@/lib/catalog/types";
import {
  CATALOG_ERRORS,
  catalogErrorMessage,
  validatePromotionInput,
} from "@/lib/catalog/validation";
import { getAdminClient } from "@/lib/supabase/admin";

const PROMOTION_SELECT =
  "id, name, starts_at, ends_at, is_active, prices:promotion_prices(service_id, sale_price)";

type Client = ReturnType<typeof getAdminClient>;
type PromotionResult = CatalogResult<{ id: string }>;

const failure = (error: string): { ok: false; error: string } => ({ ok: false, error });

function dbFailure(context: string, error: unknown, fallback: string) {
  console.error(context, error);
  return failure(catalogErrorMessage(error, fallback));
}

export async function getPromotionAdminData(): Promise<{
  promotions: AdminPromotion[];
  services: PromotionService[];
}> {
  await requireAdminPermission(AdminPermission.SERVICES_MANAGE);
  const supabase = getAdminClient();

  const [promotions, services] = await Promise.all([
    supabase.from("promotions").select(PROMOTION_SELECT).order("starts_at", { ascending: false }),
    supabase
      .from("service_catalog")
      .select("id, name, kind, duration, base_price, is_active, category_name")
      .order("created_at", { ascending: true }),
  ]);
  if (promotions.error) throw new Error(`Failed to load promotions: ${promotions.error.message}`);
  if (services.error) throw new Error(`Failed to load services: ${services.error.message}`);

  const now = Date.now();
  return {
    promotions: (promotions.data ?? []).map((row) => ({
      ...row,
      prices: row.prices ?? [],
      status: promotionStatus(row, now),
    })),
    services: services.data ?? [],
  };
}

/** Names the first service whose sale price save_promotion would reject. */
async function findPriceProblem(supabase: Client, prices: PromotionPrice[]) {
  const { data, error } = await supabase
    .from("services")
    .select("id, name, base_price")
    .in("id", prices.map((p) => p.service_id));
  if (error) return dbFailure("Error checking promotion prices:", error, "Gagal memeriksa harga promo.");

  const byId = new Map((data ?? []).map((row) => [row.id, row]));
  for (const price of prices) {
    const service = byId.get(price.service_id);
    if (!service) return failure(CATALOG_ERRORS.serviceNotFound);
    if (price.sale_price >= service.base_price) {
      return failure(`Harga promo ${service.name} harus lebih rendah dari harga jual normal.`);
    }
  }
  return null;
}

async function writePromotion(
  supabase: Client,
  id: string | null,
  input: PromotionInput,
  actorId: string
): Promise<PromotionResult> {
  const problem = await findPriceProblem(supabase, input.prices);
  if (problem) return problem;

  const { data, error } = await supabase.rpc("save_promotion", {
    p_id: id,
    p_name: input.name,
    p_starts_at: input.starts_at,
    p_ends_at: input.ends_at,
    p_is_active: input.is_active,
    p_prices: input.prices.map((p) => ({ ...p })),
    p_actor_id: actorId,
  });
  if (error || !data) return dbFailure("Error saving promotion:", error, "Gagal menyimpan promosi.");
  return { ok: true, data: { id: data } };
}

/** Creates a promotion, or replaces one when `id` is given. */
export async function savePromotion(id: string | null, input: PromotionInput): Promise<PromotionResult> {
  const access = await requireAdminPermission(AdminPermission.SERVICES_MANAGE);
  const parsed = validatePromotionInput(input);
  if (!parsed.ok) return parsed;
  if (!id && parsed.data.is_active && Date.parse(parsed.data.ends_at) <= Date.now()) {
    return failure("Waktu selesai sudah lewat. Pilih waktu di masa depan.");
  }

  const result = await writePromotion(getAdminClient(), id || null, parsed.data, access.userId);
  if (!result.ok) return result;

  logAdminAudit(access, {
    action: id ? "promotion.update" : "promotion.create",
    target: result.data.id,
    details: {
      name: parsed.data.name,
      startsAt: parsed.data.starts_at,
      endsAt: parsed.data.ends_at,
      isActive: parsed.data.is_active,
      serviceCount: parsed.data.prices.length,
    },
  });
  revalidateServiceCatalogData({ immediate: true });
  return result;
}

export async function setPromotionActiveState(id: string, isActive: boolean): Promise<PromotionResult> {
  const access = await requireAdminPermission(AdminPermission.SERVICES_MANAGE);
  const fallback = "Gagal mengubah status promosi.";
  if (typeof isActive !== "boolean") return failure(fallback);
  const supabase = getAdminClient();

  let name: string;
  if (isActive) {
    const { data, error } = await supabase
      .from("promotions")
      .select(PROMOTION_SELECT)
      .eq("id", id)
      .maybeSingle();
    if (error) return dbFailure("Error loading promotion:", error, fallback);
    if (!data) return failure(CATALOG_ERRORS.promotionNotFound);
    if (Date.parse(data.ends_at) <= Date.now()) {
      return failure("Periode promosi sudah lewat. Ubah waktu selesai terlebih dahulu.");
    }
    const result = await writePromotion(supabase, id, { ...data, is_active: true }, access.userId);
    if (!result.ok) return result;
    name = data.name;
  } else {
    // Turning a promotion off must work even when a later base price cut made
    // one of its sale prices invalid for save_promotion. The table trigger
    // refreshes service prices.
    const { data, error } = await supabase
      .from("promotions")
      .update({ is_active: false })
      .eq("id", id)
      .select("id, name")
      .maybeSingle();
    if (error) return dbFailure("Error deactivating promotion:", error, fallback);
    if (!data) return failure(CATALOG_ERRORS.promotionNotFound);
    name = data.name;
  }

  logAdminAudit(access, {
    action: isActive ? "promotion.activate" : "promotion.deactivate",
    target: id,
    details: { name },
  });
  revalidateServiceCatalogData({ immediate: true });
  return { ok: true, data: { id } };
}
