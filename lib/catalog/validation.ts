import type {
  BundleComponentInput,
  CatalogResult,
  PromotionInput,
  ServiceInput,
  ServiceUpdateInput,
} from "@/lib/catalog/types";
import { totalSessions } from "@/lib/catalog/pricing";

/** Limits mirror the check constraints in migration 047. */
export const CATALOG_LIMITS = {
  serviceName: 120,
  shortName: 80,
  description: 2000,
  duration: 1440,
  price: 1_000_000_000,
  bundleMin: 2,
  bundleMax: 20,
} as const;

export const CATALOG_ERRORS = {
  duplicateName: "Nama layanan sudah dipakai layanan aktif lain. Gunakan nama yang berbeda.",
  bundleSize: `Paket bundle harus berisi ${CATALOG_LIMITS.bundleMin} sampai ${CATALOG_LIMITS.bundleMax} sesi.`,
  componentNotSingle: "Isi bundle harus berupa layanan tunggal, bukan bundle lain.",
  usedInBundle: "Layanan ini dipakai di dalam bundle lain, jadi tidak bisa diubah menjadi bundle.",
  invalidBundle: "Isi bundle tidak valid. Periksa kembali setiap baris.",
  serviceNotFound: "Layanan tidak ditemukan.",
  promotionNeedsPrices: "Pilih minimal satu layanan untuk promosi ini.",
  promotionPriceInvalid: "Harga promo harus lebih dari 0 dan lebih rendah dari harga jual normal.",
  promotionNotFound: "Promosi tidak ditemukan.",
  promotionWindow: "Waktu selesai harus setelah waktu mulai.",
} as const;

class InvalidInput extends Error {}

function fail(message: string): never {
  throw new InvalidInput(message);
}

function attempt<T>(build: () => T): CatalogResult<T> {
  try {
    return { ok: true, data: build() };
  } catch (error) {
    if (error instanceof InvalidInput) return { ok: false, error: error.message };
    throw error;
  }
}

function record(value: unknown, message: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(message);
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isInt(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function int(value: unknown, min: number, max: number, message: string): number {
  return isInt(value, min, max) ? value : fail(message);
}

function optionalInt(value: unknown, min: number, max: number, message: string): number | null {
  return value === null || value === undefined || value === "" ? null : int(value, min, max, message);
}

function requiredText(value: unknown, max: number, label: string): string {
  const result = text(value);
  if (!result) fail(`${label} wajib diisi.`);
  if (result.length > max) fail(`${label} maksimal ${max} karakter.`);
  return result;
}

const PRICE_MAX = CATALOG_LIMITS.price;

export function validateLocationName(value: unknown): CatalogResult<string> {
  return attempt(() => requiredText(value, CATALOG_LIMITS.shortName, "Nama lokasi"));
}

function parseComponents(value: unknown): BundleComponentInput[] {
  if (!Array.isArray(value)) fail(CATALOG_ERRORS.invalidBundle);
  const components = value.map((entry, index): BundleComponentInput => {
    const row = record(entry, CATALOG_ERRORS.invalidBundle);
    const prefix = `Isi bundle baris ${index + 1}:`;
    const componentId = text(row.component_id) || null;
    const label = componentId ? null : text(row.label);
    if (!componentId && !label) fail(`${prefix} pilih perawatan atau isi nama pilihan bebas.`);
    if (label && label.length > CATALOG_LIMITS.shortName) {
      fail(`${prefix} nama maksimal ${CATALOG_LIMITS.shortName} karakter.`);
    }
    return {
      component_id: componentId,
      label,
      quantity: int(row.quantity, 1, CATALOG_LIMITS.bundleMax, `${prefix} jumlah harus 1 sampai ${CATALOG_LIMITS.bundleMax}.`),
      duration: optionalInt(row.duration, 1, CATALOG_LIMITS.duration, `${prefix} durasi harus 1 sampai ${CATALOG_LIMITS.duration} menit.`),
      unit_value: optionalInt(row.unit_value, 1, PRICE_MAX, `${prefix} nilai per sesi harus lebih dari 0.`),
    };
  });

  const total = totalSessions(components);
  if (components.length > 0 && (total < CATALOG_LIMITS.bundleMin || total > CATALOG_LIMITS.bundleMax)) {
    fail(CATALOG_ERRORS.bundleSize);
  }
  return components;
}

type FieldParsers = { [K in keyof Required<ServiceInput>]: (value: unknown) => Required<ServiceInput>[K] };

const SERVICE_FIELDS: FieldParsers = {
  name: (value) => requiredText(value, CATALOG_LIMITS.serviceName, "Nama layanan"),
  description: (value) => {
    const result = text(value);
    if (result.length > CATALOG_LIMITS.description) {
      fail(`Deskripsi maksimal ${CATALOG_LIMITS.description} karakter.`);
    }
    return result || null;
  },
  duration: (value) =>
    int(value, 1, CATALOG_LIMITS.duration, `Durasi harus 1 sampai ${CATALOG_LIMITS.duration} menit.`),
  base_price: (value) => int(value, 1, PRICE_MAX, "Harga jual normal harus lebih dari 0."),
  list_price: (value) => optionalInt(value, 1, PRICE_MAX, "Harga coret harus lebih dari 0."),
  category_id: (value) => text(value) || fail("Pilih kategori layanan."),
  location_id: (value) => text(value) || null,
  image_url: (value) => text(value) || null,
  components: parseComponents,
};

/** Only known fields pass, so callers cannot write price, kind or Scalev columns. */
function parseServiceFields(value: unknown, partial: boolean): ServiceUpdateInput {
  const input = record(value, "Data layanan tidak valid.");
  const output: Record<string, unknown> = {};
  for (const key of Object.keys(SERVICE_FIELDS) as (keyof FieldParsers)[]) {
    if (input[key] === undefined && (partial || key === "components")) continue;
    output[key] = SERVICE_FIELDS[key](input[key]);
  }
  return output as ServiceUpdateInput;
}

export function checkListPrice(basePrice: number, listPrice: number | null): string | null {
  return listPrice !== null && listPrice <= basePrice
    ? "Harga coret harus lebih tinggi dari harga jual normal. Kosongkan jika tidak dipakai."
    : null;
}

export function validateServiceInput(value: unknown): CatalogResult<ServiceInput> {
  return attempt(() => {
    const input = parseServiceFields(value, false) as ServiceInput;
    const problem = checkListPrice(input.base_price, input.list_price);
    return problem ? fail(problem) : input;
  });
}

export function validateServiceUpdate(value: unknown): CatalogResult<ServiceUpdateInput> {
  return attempt(() => parseServiceFields(value, true));
}

function timestamp(value: unknown, message: string): string {
  const raw = text(value);
  // Require an offset so the server's own time zone never decides.
  if (!/(Z|[+-]\d{2}(:?\d{2})?)$/i.test(raw) || Number.isNaN(Date.parse(raw))) fail(message);
  return new Date(raw).toISOString();
}

export function validatePromotionInput(value: unknown): CatalogResult<PromotionInput> {
  return attempt(() => {
    const input = record(value, "Data promosi tidak valid.");
    const name = requiredText(input.name, CATALOG_LIMITS.shortName, "Nama promosi");
    const startsAt = timestamp(input.starts_at, "Waktu mulai wajib diisi.");
    const endsAt = timestamp(input.ends_at, "Waktu selesai wajib diisi.");
    if (Date.parse(endsAt) <= Date.parse(startsAt)) fail(CATALOG_ERRORS.promotionWindow);
    if (typeof input.is_active !== "boolean") fail("Status promosi tidak valid.");
    if (!Array.isArray(input.prices) || input.prices.length === 0) {
      fail(CATALOG_ERRORS.promotionNeedsPrices);
    }

    const seen = new Set<string>();
    const prices = input.prices.map((entry) => {
      const row = record(entry, CATALOG_ERRORS.promotionPriceInvalid);
      const serviceId = text(row.service_id);
      if (!serviceId) fail(CATALOG_ERRORS.promotionPriceInvalid);
      if (seen.has(serviceId)) fail("Satu layanan hanya boleh punya satu harga promo.");
      seen.add(serviceId);
      return {
        service_id: serviceId,
        sale_price: int(row.sale_price, 1, PRICE_MAX, CATALOG_ERRORS.promotionPriceInvalid),
      };
    });

    return { name, starts_at: startsAt, ends_at: endsAt, is_active: input.is_active, prices };
  });
}

const DB_ERRORS: [RegExp, string][] = [
  [/services_active_name_unique/, CATALOG_ERRORS.duplicateName],
  [/service_locations_name_key/, "Nama lokasi sudah digunakan."],
  [/services_name_length/, `Nama layanan harus 1 sampai ${CATALOG_LIMITS.serviceName} karakter.`],
  [/services_duration/, `Durasi harus 1 sampai ${CATALOG_LIMITS.duration} menit.`],
  [/services_category_id_fkey/, "Kategori layanan tidak ditemukan."],
  [/services_location_id_fkey/, "Lokasi tidak ditemukan."],
  [/bundle_size_invalid/, CATALOG_ERRORS.bundleSize],
  [/bundle_component_must_be_single/, CATALOG_ERRORS.componentNotSingle],
  [/service_used_in_bundle/, CATALOG_ERRORS.usedInBundle],
  [/service_components_component_id_fkey/, "Perawatan di dalam bundle tidak ditemukan."],
  [/invalid_components|service_components_/, CATALOG_ERRORS.invalidBundle],
  [/service_not_found/, CATALOG_ERRORS.serviceNotFound],
  [/promotion_needs_prices/, CATALOG_ERRORS.promotionNeedsPrices],
  [/promotion_price_invalid|promotion_prices_/, CATALOG_ERRORS.promotionPriceInvalid],
  [/promotion_not_found/, CATALOG_ERRORS.promotionNotFound],
  [/promotions_window/, CATALOG_ERRORS.promotionWindow],
];

export function catalogErrorMessage(error: unknown, fallback: string): string {
  const message =
    error && typeof error === "object" && "message" in error && typeof error.message === "string"
      ? error.message
      : "";
  return DB_ERRORS.find(([pattern]) => pattern.test(message))?.[1] ?? fallback;
}
