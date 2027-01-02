"use server";

import { revalidatePath } from "next/cache";
import {
  APP_SETTING_LIMITS,
  isValidAppSetting,
  type AppSettings,
} from "@/lib/admin/app-settings";
import { AdminPermission } from "@/lib/auth/admin-rbac";
import { logAdminAudit, requireAdminPermission } from "@/lib/auth/admin-rbac-server";
import { getAdminClient } from "@/lib/supabase/admin";
import type { AdminActionResult } from "@/lib/vouchers/admin";

const COLUMNS = "pending_order_expiry_hours, member_min_age_years";
const SAVE_FAILED = "Gagal menyimpan pengaturan.";

export async function getAppSettings(): Promise<AppSettings> {
  await requireAdminPermission(AdminPermission.SETTINGS_MANAGE_SENSITIVE);

  const { data, error } = await getAdminClient().from("app_settings").select(COLUMNS).single();
  if (error) {
    console.error("Error loading app settings:", error);
    throw error;
  }
  return {
    pendingOrderExpiryHours: data.pending_order_expiry_hours,
    memberMinAgeYears: data.member_min_age_years,
  };
}

export async function updateAppSettings(input: AppSettings): Promise<AdminActionResult> {
  const access = await requireAdminPermission(AdminPermission.SETTINGS_MANAGE_SENSITIVE);

  const hours = input?.pendingOrderExpiryHours;
  const years = input?.memberMinAgeYears;
  if (!isValidAppSetting("pendingOrderExpiryHours", hours)) {
    const { min, max } = APP_SETTING_LIMITS.pendingOrderExpiryHours;
    return { success: false, message: `Batas waktu pembayaran harus ${min} sampai ${max} jam.` };
  }
  if (!isValidAppSetting("memberMinAgeYears", years)) {
    const { min, max } = APP_SETTING_LIMITS.memberMinAgeYears;
    return { success: false, message: `Usia minimum member harus ${min} sampai ${max} tahun.` };
  }

  const { data, error } = await getAdminClient()
    .from("app_settings")
    .update({
      pending_order_expiry_hours: hours,
      member_min_age_years: years,
      updated_at: new Date().toISOString(),
    })
    .eq("id", true)
    .select(COLUMNS)
    .maybeSingle();

  if (error || !data) {
    console.error("Error saving app settings:", error ?? "app_settings row missing");
    return { success: false, message: SAVE_FAILED };
  }

  logAdminAudit(access, {
    action: "settings.app_update",
    target: "app_settings",
    details: { pendingOrderExpiryHours: hours, memberMinAgeYears: years },
  });
  revalidatePath("/admin/settings", "page");
  return { success: true, message: "Pengaturan berhasil disimpan." };
}
