import "server-only";

import { canonicalEmailAddress } from "@/lib/email-address";
import { customerPhoneKey, normalizeIndonesianPhone } from "@/lib/phone";
import { getAdminClient } from "@/lib/supabase/admin";
import type {
  DiscountCode,
  DiscountCodeInsert,
  DiscountCodeUpdate,
} from "@/lib/database.types";

export const DISCOUNT_TYPES = ["FIXED_AMOUNT", "PERCENTAGE"] as const;
export const DISCOUNT_REDEMPTION_STATUSES = [
  "PENDING",
  "SUCCEEDED",
  "VOID",
] as const;

export type DiscountType = (typeof DISCOUNT_TYPES)[number];
export type DiscountRedemptionStatus =
  (typeof DISCOUNT_REDEMPTION_STATUSES)[number];

export type DiscountValidationReason =
  | "INVALID"
  | "INACTIVE"
  | "NOT_STARTED"
  | "EXPIRED"
  | "GLOBAL_LIMIT_REACHED"
  | "CUSTOMER_LIMIT_REACHED";

const DISCOUNT_CODE_COLUMNS =
  "id, code, is_active, discount_type, discount_value, starts_at, ends_at, max_total_uses, max_uses_per_customer, created_at, updated_at";

type DiscountCodeRecord = Omit<DiscountCode, "normalized_code">;

// The deprecated column is never read. Admin screens still type it, and the
// database keeps it equal to `code`.
function withLegacyCode(record: DiscountCodeRecord): DiscountCode {
  return { ...record, normalized_code: record.code };
}

const LIMIT_ENFORCING_REDEMPTION_STATUSES = ["PENDING", "SUCCEEDED"] as const;

export interface DiscountQuote {
  discountCodeId: string;
  code: string;
  discountType: DiscountType;
  discountValue: number;
  subtotalAmount: number;
  discountAmount: number;
  totalAmount: number;
}

export type DiscountValidationResult =
  | {
      valid: true;
      quote: DiscountQuote;
    }
  | {
      valid: false;
      reason: DiscountValidationReason;
      message: string;
    };

export interface DiscountCodeFormInput {
  code: string;
  discountType: DiscountType;
  discountValue: number;
  isActive: boolean;
  startsAt?: string | null;
  endsAt?: string | null;
  maxTotalUses?: number | null;
  maxUsesPerCustomer?: number | null;
}

export interface DiscountCodeWithStats extends DiscountCode {
  successful_redemption_count: number;
}

interface DiscountRedemptionLimitRow {
  customer_id: string;
  customer_email_normalized: string;
  customer_phone_normalized: string;
}

type NormalizedDiscountCode = Omit<DiscountCodeRecord, "discount_type"> & {
  discount_type: DiscountType;
};

function isDiscountType(value: string): value is DiscountType {
  return DISCOUNT_TYPES.includes(value as DiscountType);
}

function buildInvalidResult(
  reason: DiscountValidationReason,
  message: string
): DiscountValidationResult {
  return { valid: false, reason, message };
}

function toOptionalDateString(value?: string | null) {
  const normalized = value?.trim();
  return normalized ? normalized : null;
}

function normalizeLimit(value?: number | null) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return null;
  }

  return value >= 0 ? Math.floor(value) : null;
}

function parseDateOrThrow(value: string, fieldLabel: string) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`${fieldLabel} tidak valid.`);
  }

  return parsed.toISOString();
}

function normalizeDiscountCodeRecord(
  record: DiscountCodeRecord | null
): NormalizedDiscountCode | null {
  if (!record || !isDiscountType(record.discount_type)) {
    return null;
  }

  return {
    ...record,
    discount_type: record.discount_type,
  };
}

function getDiscountValueNumber(value: number) {
  if (!Number.isFinite(value)) {
    return 0;
  }

  return value;
}

export function normalizeDiscountCode(code: string) {
  return code.trim().toUpperCase();
}

export function calculateDiscountAmount(
  subtotalAmount: number,
  discountType: DiscountType,
  discountValue: number
) {
  const normalizedSubtotal = Math.max(0, Math.round(subtotalAmount));
  const normalizedValue = Math.max(0, getDiscountValueNumber(discountValue));
  const rawDiscount =
    discountType === "FIXED_AMOUNT"
      ? Math.round(normalizedValue)
      : Math.round((normalizedSubtotal * normalizedValue) / 100);

  return Math.min(normalizedSubtotal, Math.max(0, rawDiscount));
}

async function findCustomerIdByPhone(phone: string): Promise<string | null> {
  const phoneKey = customerPhoneKey(phone);
  if (!phoneKey) {
    return null;
  }

  const { data, error } = await getAdminClient()
    .from("customers")
    .select("id")
    .eq("phone", phoneKey)
    .maybeSingle();

  if (error) {
    console.error("Error loading customer for discount limit:", error);
    throw new Error("Gagal memeriksa kuota kode diskon.");
  }

  return data?.id ?? null;
}

export async function validateDiscountForCheckout(input: {
  discountCode: string;
  subtotalAmount: number;
  customerEmail: string;
  customerPhone: string;
  now?: Date;
}): Promise<DiscountValidationResult> {
  const normalizedCode = normalizeDiscountCode(input.discountCode);
  if (!normalizedCode) {
    return buildInvalidResult("INVALID", "Kode diskon tidak valid.");
  }

  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from("discount_codes")
    .select(DISCOUNT_CODE_COLUMNS)
    .eq("code", normalizedCode)
    .maybeSingle();

  if (error) {
    console.error("Error loading discount code:", error);
    throw new Error("Gagal memuat kode diskon.");
  }

  const discountCode = normalizeDiscountCodeRecord(data);
  if (!discountCode) {
    return buildInvalidResult("INVALID", "Kode diskon tidak ditemukan.");
  }

  if (!discountCode.is_active) {
    return buildInvalidResult("INACTIVE", "Kode diskon sedang tidak aktif.");
  }

  const now = input.now ?? new Date();
  if (discountCode.starts_at && now < new Date(discountCode.starts_at)) {
    return buildInvalidResult("NOT_STARTED", "Kode diskon belum berlaku.");
  }

  if (discountCode.ends_at && now > new Date(discountCode.ends_at)) {
    return buildInvalidResult("EXPIRED", "Kode diskon sudah kedaluwarsa.");
  }

  const { data: successfulRedemptions, error: redemptionsError } = await supabase
    .from("discount_code_redemptions")
    .select("customer_id, customer_email_normalized, customer_phone_normalized")
    .eq("discount_code_id", discountCode.id)
    .in("status", [...LIMIT_ENFORCING_REDEMPTION_STATUSES]);

  if (redemptionsError) {
    console.error("Error loading discount redemptions:", redemptionsError);
    throw new Error("Gagal memeriksa kuota kode diskon.");
  }

  const redemptionRows =
    (successfulRedemptions as DiscountRedemptionLimitRow[] | null) ?? [];

  if (
    discountCode.max_total_uses !== null &&
    redemptionRows.length >= discountCode.max_total_uses
  ) {
    return buildInvalidResult(
      "GLOBAL_LIMIT_REACHED",
      "Kuota kode diskon sudah habis."
    );
  }

  const normalizedEmail = canonicalEmailAddress(input.customerEmail);
  const normalizedPhone = normalizeIndonesianPhone(input.customerPhone);
  // Same match as reserve_discount_redemption: the customer behind this
  // phone, or the same email or phone on the redemption itself.
  const customerId =
    discountCode.max_uses_per_customer !== null && redemptionRows.length > 0
      ? await findCustomerIdByPhone(input.customerPhone)
      : null;
  const customerUseCount = redemptionRows.filter(
    (row) =>
      (customerId !== null && row.customer_id === customerId) ||
      row.customer_email_normalized === normalizedEmail ||
      row.customer_phone_normalized === normalizedPhone
  ).length;

  if (
    discountCode.max_uses_per_customer !== null &&
    customerUseCount >= discountCode.max_uses_per_customer
  ) {
    return buildInvalidResult(
      "CUSTOMER_LIMIT_REACHED",
      "Kode diskon sudah pernah dipakai untuk email atau nomor ini."
    );
  }

  const discountAmount = calculateDiscountAmount(
    input.subtotalAmount,
    discountCode.discount_type,
    discountCode.discount_value
  );

  return {
    valid: true,
    quote: {
      discountCodeId: discountCode.id,
      code: discountCode.code,
      discountType: discountCode.discount_type,
      discountValue: discountCode.discount_value,
      subtotalAmount: Math.max(0, Math.round(input.subtotalAmount)),
      discountAmount,
      totalAmount: Math.max(
        0,
        Math.round(input.subtotalAmount) - discountAmount
      ),
    },
  };
}

export async function getDiscountCodesWithStats() {
  const supabase = getAdminClient();
  const [{ data: codes, error: codesError }, { data: redemptions, error: redemptionsError }] =
    await Promise.all([
      supabase.from("discount_codes").select(DISCOUNT_CODE_COLUMNS).order("created_at", { ascending: false }),
      supabase
        .from("discount_code_redemptions")
        .select("discount_code_id")
        .eq("status", "SUCCEEDED"),
    ]);

  if (codesError) {
    console.error("Error fetching discount codes:", codesError);
    return [];
  }

  if (redemptionsError) {
    console.error("Error fetching discount redemption stats:", redemptionsError);
    return [];
  }

  const countsByCodeId = new Map<string, number>();
  (redemptions ?? []).forEach((row) => {
    if (!row.discount_code_id) {
      return;
    }

    const current = countsByCodeId.get(row.discount_code_id) ?? 0;
    countsByCodeId.set(row.discount_code_id, current + 1);
  });

  return ((codes ?? []) as DiscountCodeRecord[]).map((code) => ({
    ...withLegacyCode(code),
    successful_redemption_count: countsByCodeId.get(code.id) ?? 0,
  })) satisfies DiscountCodeWithStats[];
}

function normalizeDiscountCodeFormInput(input: DiscountCodeFormInput) {
  const normalizedCode = normalizeDiscountCode(input.code);
  if (!normalizedCode) {
    throw new Error("Kode diskon wajib diisi.");
  }

  if (!isDiscountType(input.discountType)) {
    throw new Error("Tipe diskon tidak valid.");
  }

  const discountValue = getDiscountValueNumber(input.discountValue);
  if (!Number.isFinite(discountValue) || discountValue < 0) {
    throw new Error("Nilai diskon harus berupa angka 0 atau lebih.");
  }

  if (input.discountType === "PERCENTAGE" && discountValue > 100) {
    throw new Error("Diskon persentase maksimal 100%.");
  }

  const startsAt = toOptionalDateString(input.startsAt);
  const endsAt = toOptionalDateString(input.endsAt);

  const normalizedStartsAt = startsAt
    ? parseDateOrThrow(startsAt, "Tanggal mulai")
    : null;
  const normalizedEndsAt = endsAt
    ? parseDateOrThrow(endsAt, "Tanggal berakhir")
    : null;

  if (
    normalizedStartsAt &&
    normalizedEndsAt &&
    new Date(normalizedStartsAt) > new Date(normalizedEndsAt)
  ) {
    throw new Error("Tanggal mulai harus sebelum atau sama dengan tanggal berakhir.");
  }

  return {
    code: normalizedCode,
    discount_type: input.discountType,
    discount_value: discountValue,
    is_active: input.isActive,
    starts_at: normalizedStartsAt,
    ends_at: normalizedEndsAt,
    max_total_uses: normalizeLimit(input.maxTotalUses),
    max_uses_per_customer: normalizeLimit(input.maxUsesPerCustomer),
  };
}

function toFriendlyDiscountWriteError(error: {
  code?: string;
  message?: string;
}) {
  if (error.code === "23505") {
    return "Kode diskon sudah digunakan. Pakai kode lain.";
  }

  return error.message || "Gagal menyimpan kode diskon.";
}

export async function createDiscountCodeRecord(input: DiscountCodeFormInput) {
  const supabase = getAdminClient();
  const payload: DiscountCodeInsert = normalizeDiscountCodeFormInput(input);

  const { data, error } = await supabase
    .from("discount_codes")
    .insert(payload)
    .select(DISCOUNT_CODE_COLUMNS)
    .single();

  if (error) {
    throw new Error(toFriendlyDiscountWriteError(error));
  }

  return withLegacyCode(data as DiscountCodeRecord);
}

export async function updateDiscountCodeRecord(
  id: string,
  input: DiscountCodeFormInput
) {
  const supabase = getAdminClient();
  const payload: DiscountCodeUpdate = normalizeDiscountCodeFormInput(input);

  const { data, error } = await supabase
    .from("discount_codes")
    .update(payload)
    .eq("id", id)
    .select(DISCOUNT_CODE_COLUMNS)
    .single();

  if (error) {
    throw new Error(toFriendlyDiscountWriteError(error));
  }

  return withLegacyCode(data as DiscountCodeRecord);
}

export async function setDiscountCodeActiveStateRecord(
  id: string,
  isActive: boolean
) {
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from("discount_codes")
    .update({ is_active: isActive })
    .eq("id", id)
    .select(DISCOUNT_CODE_COLUMNS)
    .single();

  if (error) {
    throw new Error("Gagal mengubah status kode diskon.");
  }

  return withLegacyCode(data as DiscountCodeRecord);
}
