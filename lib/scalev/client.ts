import "server-only";

import { cache } from "react";
import { getScalevConfig } from "@/lib/scalev/config";
import { ensureScalevIpv4First } from "@/lib/scalev/network";
import {
  scalevOrderPaymentMethod,
  splitScalevPaymentCodes,
} from "@/lib/scalev/payment-codes";
import type {
  ScalevApiEnvelope,
  ScalevCatalogProductInput,
  ScalevOrderCreateInput,
  ScalevOrderRecord,
  ScalevPaymentIntentResponse,
  ScalevPaymentStatusResponse,
  ScalevProductRecord,
  ScalevSettlementStatusResponse,
  ScalevStoreRecord,
  ScalevPaymentMethod,
  ScalevVABankCode,
} from "@/lib/scalev/types";
import { isScalevVABankCode } from "@/lib/scalev/types";

class ScalevApiError extends Error {
  status: number;
  path: string;
  responseBody: unknown;

  constructor(path: string, status: number, responseBody: unknown) {
    super(
      `Scalev request failed: ${status} ${path}${
        responseBody ? ` | ${formatScalevErrorBody(responseBody)}` : ""
      }`
    );
    this.name = "ScalevApiError";
    this.status = status;
    this.path = path;
    this.responseBody = responseBody;
  }
}

function formatScalevErrorBody(value: unknown) {
  if (typeof value === "string") {
    return value;
  }

  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function normalizeScalevMetaThumbnail(metaThumbnail?: string) {
  if (!metaThumbnail) {
    return undefined;
  }

  try {
    const url = new URL(metaThumbnail);
    const isSignedSupabaseObject =
      url.pathname.includes("/storage/v1/object/sign/") &&
      url.searchParams.has("token");

    if (isSignedSupabaseObject) {
      console.warn(
        "[Scalev] Skipping signed Supabase meta_thumbnail because Scalev /products returns 500 for this URL shape."
      );
      return undefined;
    }
  } catch {
    return metaThumbnail;
  }

  return metaThumbnail;
}

interface ScalevRequestOptions {
  baseUrl?: string;
}

async function executeScalevRequest(
  path: string,
  init?: RequestInit,
  options: ScalevRequestOptions = {}
) {
  ensureScalevIpv4First();
  const config = getScalevConfig();
  const response = await fetch(`${options.baseUrl || config.apiBaseUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });

  const rawText = await response.text().catch(() => "");
  const parsedJson = rawText
    ? (() => {
        try {
          return JSON.parse(rawText);
        } catch {
          return null;
        }
      })()
    : null;
  if (!response.ok) {
    throw new ScalevApiError(
      path,
      response.status,
      parsedJson || rawText || null
    );
  }

  return {
    json: parsedJson as unknown,
    rawText,
    status: response.status,
  };
}

async function scalevJsonRequest<T>(
  path: string,
  init?: RequestInit,
  options: ScalevRequestOptions = {}
): Promise<T> {
  const response = await executeScalevRequest(path, init, options);
  if (response.json === null) {
    throw new ScalevApiError(
      path,
      response.status,
      response.rawText || null
    );
  }

  const json = response.json as ScalevApiEnvelope<T> | T;
  if (typeof json === "object" && json !== null && "data" in json) {
    return json.data;
  }

  return json;
}

async function scalevNoContentRequest(
  path: string,
  init?: RequestInit,
  options: ScalevRequestOptions = {}
): Promise<void> {
  await executeScalevRequest(path, init, options);
}

function getVariantFromProduct(
  product: ScalevProductRecord,
  variantId?: number
) {
  if (variantId) {
    return product.variants.find((item) => item.id === variantId) || null;
  }

  return product.variants[0] || null;
}

async function fetchScalevStore(
  signal?: AbortSignal
): Promise<ScalevStoreRecord> {
  const config = getScalevConfig();
  const result = await scalevJsonRequest<{
    results: ScalevStoreRecord[];
  }>(
    `/stores?search=${encodeURIComponent(config.storeNameSearch)}&page_size=25`,
    { signal }
  );

  const store =
    result.results.find((item) => item.unique_id === config.storeUniqueId) || null;

  if (!store) {
    throw new Error(`Scalev store not found for ${config.storeUniqueId}`);
  }

  return store;
}

export const resolveScalevStore = cache(
  async (): Promise<ScalevStoreRecord> => fetchScalevStore()
);

export interface ScalevCheckoutAvailability {
  source: "provider" | "fallback";
  store: ScalevStoreRecord;
  paymentMethods: ScalevPaymentMethod[];
  subPaymentMethods: ScalevVABankCode[];
}

function uniqueKnownVABanks(bankCodes: string[]) {
  return [...new Set(bankCodes.filter(isScalevVABankCode))];
}

/** The store and its payment codes exactly as Scalev lists them. Throws on any provider failure. */
export interface ScalevPaymentListing {
  store: ScalevStoreRecord;
  paymentCodes: string[];
}

export async function fetchScalevPaymentListing(
  signal?: AbortSignal
): Promise<ScalevPaymentListing> {
  const store = signal ? await fetchScalevStore(signal) : await resolveScalevStore();
  const paymentCodes = await scalevJsonRequest<string[]>(
    `/stores/${store.id}/payment-methods`,
    { signal }
  );
  return { store, paymentCodes };
}

/**
 * Turns a provider listing into checkout availability, or, with no listing
 * (the provider failed), the configured fallback methods.
 */
export function resolveScalevCheckoutAvailability(
  listing: ScalevPaymentListing | null
): ScalevCheckoutAvailability {
  const config = getScalevConfig();
  const fallbackEnabledMethods = config.fallbackPaymentMethods.filter(
    (method) => !config.disabledPaymentMethods.includes(method)
  );

  if (!listing) {
    return {
      source: "fallback",
      store: {
        id: 0,
        name: config.storeNameSearch,
        unique_id: config.storeUniqueId,
      },
      paymentMethods: fallbackEnabledMethods,
      subPaymentMethods: config.fallbackVABanks,
    };
  }

  const { store } = listing;
  const { paymentMethods: listedMethods, vaBanks: listedVABanks } =
    splitScalevPaymentCodes(listing.paymentCodes);
  const allowedRuntimeMethods = listedMethods.filter(
    (method) => !config.disabledPaymentMethods.includes(method)
  );
  const effectivePaymentMethods =
    allowedRuntimeMethods.length > 0 ? allowedRuntimeMethods : fallbackEnabledMethods;
  const runtimeVABanks = [
    ...new Set([
      ...listedVABanks,
      ...uniqueKnownVABanks(
        Array.isArray(store.sub_payment_methods) ? store.sub_payment_methods : []
      ),
    ]),
  ];
  const requiresVABankFallback =
    effectivePaymentMethods.includes("va") && runtimeVABanks.length === 0;
  const usedFallback = allowedRuntimeMethods.length === 0 || requiresVABankFallback;

  return {
    source: usedFallback ? "fallback" : "provider",
    store,
    paymentMethods: effectivePaymentMethods,
    subPaymentMethods: requiresVABankFallback ? config.fallbackVABanks : runtimeVABanks,
  };
}

export async function getScalevCheckoutAvailability(
  signal?: AbortSignal
): Promise<ScalevCheckoutAvailability> {
  // Local configuration errors surface here instead of hiding behind fallback.
  getScalevConfig();

  let listing: ScalevPaymentListing | null = null;
  try {
    listing = await fetchScalevPaymentListing(signal);
  } catch (error) {
    console.warn("[Scalev] Falling back to configured payment methods:", error);
  }
  return resolveScalevCheckoutAvailability(listing);
}

export async function listScalevProducts(search?: string) {
  const config = getScalevConfig();
  const suffix = search ? `?search=${encodeURIComponent(search)}&page_size=25` : "?page_size=25";
  return scalevJsonRequest<ScalevProductRecord[]>(
    `/products${suffix}`,
    undefined,
    { baseUrl: config.catalogApiBaseUrl }
  );
}

export async function getScalevProduct(id: number) {
  const config = getScalevConfig();
  return scalevJsonRequest<ScalevProductRecord>(
    `/products/${id}`,
    undefined,
    { baseUrl: config.catalogApiBaseUrl }
  );
}

export async function createScalevProduct(input: ScalevCatalogProductInput) {
  const config = getScalevConfig();
  const metaThumbnail = normalizeScalevMetaThumbnail(input.metaThumbnail);
  const normalizedInput = { ...input, metaThumbnail };

  const product = await scalevJsonRequest<ScalevProductRecord>("/products", {
    method: "POST",
    body: JSON.stringify({
      name: normalizedInput.name,
      description: normalizedInput.description,
      public_name: normalizedInput.publicName,
      rich_description: normalizedInput.richDescription,
      item_type: normalizedInput.itemType,
      meta_thumbnail: normalizedInput.metaThumbnail,
      variants: normalizedInput.variants.map((variant) => ({
        price: variant.price,
        weight: variant.weight,
        metadata: variant.metadata,
        is_checked: true,
      })),
    }),
  }, { baseUrl: config.catalogApiBaseUrl });

  const primaryVariant = getVariantFromProduct(product);
  if (!primaryVariant) {
    throw new Error("Scalev product created without a primary variant");
  }

  return { product, primaryVariant };
}

export async function updateScalevProduct(
  id: number,
  input: ScalevCatalogProductInput
) {
  const config = getScalevConfig();
  const metaThumbnail = normalizeScalevMetaThumbnail(input.metaThumbnail);
  const normalizedInput = { ...input, metaThumbnail };

  await scalevJsonRequest<ScalevProductRecord>(`/products/${id}`, {
    method: "PATCH",
    body: JSON.stringify({
      name: normalizedInput.name,
      description: normalizedInput.description,
      public_name: normalizedInput.publicName,
      rich_description: normalizedInput.richDescription,
      item_type: normalizedInput.itemType,
      meta_thumbnail: normalizedInput.metaThumbnail,
    }),
  }, { baseUrl: config.catalogApiBaseUrl });

  const targetVariant = normalizedInput.variants[0];
  if (!targetVariant) {
    throw new Error("Scalev product update requires a primary variant");
  }

  await scalevNoContentRequest(
    `/products/${id}/variants/bulk`,
    {
      method: "PATCH",
      body: JSON.stringify({
        field: "price",
        value: targetVariant.price,
      }),
    },
    { baseUrl: config.catalogApiBaseUrl }
  );

  const product = await getScalevProduct(id);

  const primaryVariant = getVariantFromProduct(product, input.variants[0]?.variantId);
  if (!primaryVariant) {
    throw new Error("Scalev product update did not return the target variant");
  }

  return { product, primaryVariant };
}

export async function attachProductToScalevStore(productId: number) {
  const store = await resolveScalevStore();

  await scalevJsonRequest<unknown>(`/stores/${store.id}/products`, {
    method: "POST",
    body: JSON.stringify({
      product_ids: [productId],
    }),
  });
}

export async function createScalevOrder(input: ScalevOrderCreateInput) {
  return scalevJsonRequest<ScalevOrderRecord>("/order", {
    method: "POST",
    body: JSON.stringify({
      customer_name: input.customer_name,
      customer_email: input.customer_email,
      customer_phone: input.customer_phone,
      store_unique_id: input.store_unique_id,
      ordervariants: input.ordervariants,
      product_discount: input.productDiscount,
      // Virtual accounts go out as the flat va_<bank> code the store lists,
      // so there is no separate sub_payment_method.
      payment_method: scalevOrderPaymentMethod(input),
      metadata: input.metadata,
      notes: input.notes,
    }),
  });
}

export async function createScalevPaymentIntent(orderPk: string) {
  return scalevJsonRequest<ScalevPaymentIntentResponse>(`/order/${orderPk}/payment`, {
    method: "POST",
  });
}

export async function retrieveScalevOrder(orderPk: string) {
  return scalevJsonRequest<ScalevOrderRecord>(`/order/${orderPk}`);
}

export async function getScalevOrderByPgReference(pgReferenceId: string) {
  const data = await scalevJsonRequest<{ id: string }>(
    `/order/retrieve-by-pg-reference-id?pg_reference_id=${encodeURIComponent(pgReferenceId)}`
  );

  if (!data.id) {
    return null;
  }

  return retrieveScalevOrder(data.id);
}

export async function checkScalevPaymentStatus(orderPk: string) {
  return scalevJsonRequest<ScalevPaymentStatusResponse>(`/order/${orderPk}/check-payment`);
}

export async function checkScalevSettlementStatus(orderPk: string) {
  return scalevJsonRequest<ScalevSettlementStatusResponse>(
    `/order/${orderPk}/check-settlement`
  );
}
