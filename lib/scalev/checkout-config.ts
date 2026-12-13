import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { connection } from "next/server";
import { SCALEV_PAYMENT_OPTIONS_CACHE_TAG } from "@/lib/cache-tags";
import {
  fetchScalevPaymentListing,
  resolveScalevCheckoutAvailability,
  type ScalevPaymentListing,
} from "@/lib/scalev/client";
import { buildCheckoutConfig, getScalevConfig } from "@/lib/scalev/config";
import type {
  ScalevCheckoutConfig,
  ScalevUnavailableCheckoutConfig,
} from "@/lib/scalev/types";
import {
  isScalevPaymentMethod,
  isScalevVABankCode,
} from "@/lib/scalev/types";

const CHECKOUT_CONFIG_TIMEOUT_MS = 5_000;

export function getUnavailableScalevCheckoutConfig(): ScalevUnavailableCheckoutConfig {
  return {
    availability: "unavailable",
    storeUniqueId: "",
    paymentOptions: [],
  };
}

// Only a successful provider listing is cached: a failure throws, so the
// configured fallback below is never cached and the next render asks Scalev
// again. Payment creation re-checks availability live (checkout-service).
async function getCachedScalevPaymentListing(): Promise<ScalevPaymentListing> {
  "use cache";
  cacheLife("minutes");
  cacheTag(SCALEV_PAYMENT_OPTIONS_CACHE_TAG);

  return fetchScalevPaymentListing(AbortSignal.timeout(CHECKOUT_CONFIG_TIMEOUT_MS));
}

export async function getScalevCheckoutConfig(): Promise<ScalevCheckoutConfig> {
  // Resolve per request: a build-time prerender must not bake in a listing
  // or, worse, the fallback.
  await connection();
  const config = getScalevConfig();

  let listing: ScalevPaymentListing | null = null;
  try {
    listing = await getCachedScalevPaymentListing();
  } catch (error) {
    console.warn("[Scalev] Falling back to configured payment methods:", error);
  }
  const availability = resolveScalevCheckoutAvailability(listing);

  const paymentMethods = [
    ...new Set(
      availability.paymentMethods
        .filter(isScalevPaymentMethod)
        .filter((method) => !config.disabledPaymentMethods.includes(method))
    ),
  ];
  const subPaymentMethods = [
    ...new Set(availability.subPaymentMethods.filter(isScalevVABankCode)),
  ];

  return buildCheckoutConfig(
    paymentMethods,
    subPaymentMethods,
    config.disabledPaymentMethods,
    availability.source
  );
}
