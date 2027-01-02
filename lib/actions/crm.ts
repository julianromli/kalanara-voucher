"use server";

import { revalidatePath, updateTag } from "next/cache";
import { AdminPermission } from "@/lib/auth/admin-rbac";
import { requireAdminPermission } from "@/lib/auth/admin-rbac-server";
import {
  ANNOUNCEMENT_SETTINGS_CACHE_TAG,
  LANDING_CMS_CACHE_TAG,
} from "@/lib/cache-tags";
import { createClient } from "@/lib/supabase/server";
import {
  TESTIMONIAL_SELECT,
  type TestimonialCreateInput,
  type TestimonialRecord,
  type TestimonialUpdateInput,
} from "@/lib/catalog/testimonials";
import type { SiteSetting, TestimonialInsert } from "@/lib/database.types";
import {
  LANDING_COPY_SETTING_DESCRIPTIONS,
  LANDING_COPY_SETTING_KEY,
  LANDING_COPY_SETTING_KEYS,
  isLandingCopySection,
  parseLandingCopyFromSettings,
  parseLandingCopySection,
  parseLandingCopySectionForSave,
  serializeLandingCopySection,
  type LandingCopy,
  type LandingCopySection,
} from "@/lib/landingCopy";
import {
  VOUCHER_DEFAULT_EXPIRATION_DAYS_KEY,
  normalizeVoucherExpirationDaysInput,
} from "@/lib/payment/voucher-expiry";

const SITE_SETTING_DEFAULTS = {
  announcement_text: {
    description: "Text for announcement bar at the top of the page",
  },
  announcement_countdown_end_at: {
    description: "ISO date and time when the announcement countdown ends",
  },
  announcement_countdown_enabled: {
    description: "Whether the announcement bar shows a countdown timer",
  },
  hero_image_url: {
    description: "Background image for the hero section",
  },
  [VOUCHER_DEFAULT_EXPIRATION_DAYS_KEY]: {
    description: "Default number of days a newly created voucher remains valid",
  },
} as const;

type SiteSettingKey = keyof typeof SITE_SETTING_DEFAULTS;

function revalidateCmsPaths({
  announcementChanged = false,
}: {
  announcementChanged?: boolean;
} = {}) {
  // Every public read of site_settings and testimonials is cached under one
  // of these tags (lib/publicLandingData.ts, lib/announcementSettings.ts), so
  // the tags alone refresh "/" and the public layout.
  updateTag(LANDING_CMS_CACHE_TAG);
  if (announcementChanged) {
    updateTag(ANNOUNCEMENT_SETTINGS_CACHE_TAG);
  }
  revalidatePath("/admin/crm", "page");
}

function isAnnouncementSettingKey(key: SiteSettingKey): boolean {
  return key.startsWith("announcement_");
}

function requiredPermissionForSiteSettingKey(
  key: SiteSettingKey | null
): AdminPermission {
  return key === VOUCHER_DEFAULT_EXPIRATION_DAYS_KEY
    ? AdminPermission.SETTINGS_MANAGE_SENSITIVE
    : AdminPermission.CRM_MANAGE;
}

function normalizeSiteSettingKey(key: string): SiteSettingKey | null {
  return Object.prototype.hasOwnProperty.call(SITE_SETTING_DEFAULTS, key)
    ? (key as SiteSettingKey)
    : null;
}

function normalizeTestimonialInput(
  data: TestimonialCreateInput | TestimonialUpdateInput
): TestimonialUpdateInput {
  const normalized: TestimonialUpdateInput & { initials?: unknown } = {
    ...data,
  };
  // Older clients may still send initials; the database derives them.
  delete normalized.initials;

  if (typeof data.for_text === "string") {
    normalized.for_text = data.for_text.trim();
  }

  if (typeof data.quote === "string") {
    normalized.quote = data.quote.trim();
  }

  if (typeof data.name === "string") {
    normalized.name = data.name.trim();
  }

  if (typeof data.location === "string") {
    normalized.location = data.location.trim();
  }

  if (data.sort_order !== undefined) {
    normalized.sort_order = Number.isFinite(Number(data.sort_order))
      ? Number(data.sort_order)
      : 0;
  }

  return normalized;
}

function assertCreatePayload(data: TestimonialUpdateInput): asserts data is TestimonialCreateInput {
  if (
    !data.for_text ||
    !data.quote ||
    !data.name ||
    !data.location
  ) {
    throw new Error("All testimonial fields are required.");
  }
}

export async function getSiteSetting(key: string): Promise<SiteSetting | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("site_settings")
    .select("*")
    .eq("key", key)
    .maybeSingle();

  if (error) {
    console.error("Error fetching site setting:", error);
    throw new Error("Failed to load site setting.");
  }

  return data;
}

export async function updateSiteSetting(
  key: string,
  value: string
): Promise<SiteSetting> {
  const normalizedKey = normalizeSiteSettingKey(key);
  await requireAdminPermission(
    requiredPermissionForSiteSettingKey(normalizedKey)
  );

  if (!normalizedKey) {
    throw new Error("Unsupported site setting key.");
  }

  let normalizedValue = value.trim();
  if (!normalizedValue) {
    throw new Error("Site setting value cannot be blank.");
  }

  // The site_settings_sync_validity trigger copies this value to
  // app_settings.voucher_validity_days, which the database enforces.
  if (normalizedKey === VOUCHER_DEFAULT_EXPIRATION_DAYS_KEY) {
    normalizedValue = String(
      normalizeVoucherExpirationDaysInput(normalizedValue)
    );
  }

  const supabase = await createClient();

  const { data, error } = await supabase
    .from("site_settings")
    .upsert(
      {
        key: normalizedKey,
        value: normalizedValue,
        description: SITE_SETTING_DEFAULTS[normalizedKey].description,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" }
    )
    .select("*")
    .single();

  if (error) {
    throw error;
  }

  revalidateCmsPaths({
    announcementChanged: isAnnouncementSettingKey(normalizedKey),
  });
  if (normalizedKey === VOUCHER_DEFAULT_EXPIRATION_DAYS_KEY) {
    revalidatePath("/admin/settings", "page");
  }
  return data;
}

export async function deleteSiteSetting(key: string): Promise<boolean> {
  const normalizedKey = normalizeSiteSettingKey(key);
  await requireAdminPermission(
    requiredPermissionForSiteSettingKey(normalizedKey)
  );

  if (!normalizedKey) {
    throw new Error("Unsupported site setting key.");
  }

  // Deleting the key would not reset app_settings, so the two would disagree.
  if (normalizedKey === VOUCHER_DEFAULT_EXPIRATION_DAYS_KEY) {
    throw new Error("Voucher expiration setting cannot be deleted.");
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("site_settings")
    .delete()
    .eq("key", normalizedKey);

  if (error) {
    throw error;
  }

  revalidateCmsPaths({
    announcementChanged: isAnnouncementSettingKey(normalizedKey),
  });
  return true;
}

export async function getLandingCopy(): Promise<LandingCopy> {
  await requireAdminPermission(AdminPermission.CRM_MANAGE);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("site_settings")
    .select("key, value")
    .in("key", [...LANDING_COPY_SETTING_KEYS]);

  if (error) {
    throw error;
  }

  return parseLandingCopyFromSettings(data || []);
}

export async function updateLandingCopySection(
  section: string,
  payload: unknown
): Promise<LandingCopy[LandingCopySection]> {
  await requireAdminPermission(AdminPermission.CRM_MANAGE);

  if (!isLandingCopySection(section)) {
    throw new Error("Unsupported landing copy section.");
  }

  const normalized = parseLandingCopySectionForSave(section, payload);
  const key = LANDING_COPY_SETTING_KEY[section];
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("site_settings")
    .upsert(
      {
        key,
        value: serializeLandingCopySection(section, normalized),
        description: LANDING_COPY_SETTING_DESCRIPTIONS[key],
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" }
    )
    .select("value")
    .single();

  if (error) {
    throw error;
  }

  if (!data) {
    throw new Error("Failed to save landing copy.");
  }

  revalidateCmsPaths();
  return parseLandingCopySection(section, data.value);
}

export async function getAllTestimonials(): Promise<TestimonialRecord[]> {
  await requireAdminPermission(AdminPermission.CRM_MANAGE);
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("testimonials")
    .select(TESTIMONIAL_SELECT)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false });

  if (error) {
    throw error;
  }

  return data;
}

export async function createTestimonial(
  data: TestimonialCreateInput
): Promise<TestimonialRecord> {
  await requireAdminPermission(AdminPermission.CRM_MANAGE);
  const supabase = await createClient();
  const normalizedData = normalizeTestimonialInput(data);

  assertCreatePayload(normalizedData);

  const { data: created, error } = await supabase
    .from("testimonials")
    // The generated type still requires initials; a trigger fills them.
    .insert(normalizedData as TestimonialInsert)
    .select(TESTIMONIAL_SELECT)
    .single();

  if (error) {
    throw error;
  }

  revalidateCmsPaths();
  return created;
}

export async function updateTestimonial(
  id: string,
  data: TestimonialUpdateInput
): Promise<TestimonialRecord> {
  await requireAdminPermission(AdminPermission.CRM_MANAGE);
  const supabase = await createClient();
  const normalizedData = normalizeTestimonialInput(data);

  const { data: updated, error } = await supabase
    .from("testimonials")
    .update({
      ...normalizedData,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select(TESTIMONIAL_SELECT)
    .single();

  if (error) {
    throw error;
  }

  revalidateCmsPaths();
  return updated;
}

export async function deleteTestimonial(id: string): Promise<boolean> {
  await requireAdminPermission(AdminPermission.CRM_MANAGE);
  const supabase = await createClient();

  const { error } = await supabase
    .from("testimonials")
    .delete()
    .eq("id", id);

  if (error) {
    throw error;
  }

  revalidateCmsPaths();
  return true;
}
