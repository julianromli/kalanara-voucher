import { Suspense } from "react";
import { connection } from "next/server";
import { CartCheckoutClient } from "@/app/checkout/cart/cart-checkout-client";
import { CheckoutLoadingSkeleton } from "@/app/checkout/[id]/loading";
import {
  getScalevCheckoutConfig,
  getUnavailableScalevCheckoutConfig,
} from "@/lib/scalev/checkout-config";
import { getPromoCountdownEndAt } from "@/lib/promoCountdown";

export default function CartCheckoutPage() {
  return (
    <Suspense fallback={<CheckoutLoadingSkeleton />}>
      <ProviderCartCheckout />
    </Suspense>
  );
}

async function ProviderCartCheckout() {
  // Opt into request time outside the catch below, so a prerender stops here
  // instead of logging the postponed connection() as a provider failure.
  await connection();
  const [initialPaymentConfig, promoEndAt] = await Promise.all([
    getScalevCheckoutConfig().catch((error) => {
      console.error("[Scalev] Failed to preload cart checkout config:", error);
      return getUnavailableScalevCheckoutConfig();
    }),
    getPromoCountdownEndAt(),
  ]);

  return (
    <CartCheckoutClient
      initialPaymentConfig={initialPaymentConfig}
      promoEndAt={promoEndAt}
    />
  );
}
