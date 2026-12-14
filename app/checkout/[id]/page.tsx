import { Suspense } from "react";
import { notFound } from "next/navigation";
import { CheckoutPageClient } from "@/app/checkout/[id]/checkout-page-client";
import { CheckoutLoadingSkeleton } from "@/app/checkout/[id]/loading";
import { getServiceById } from "@/lib/actions/services";
import {
  getScalevCheckoutConfig,
  getUnavailableScalevCheckoutConfig,
} from "@/lib/scalev/checkout-config";
import type { Service } from "@/lib/types";
import { toService } from "@/lib/publicServices";
import { getPromoCountdownEndAt } from "@/lib/promoCountdown";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function CheckoutPage({ params }: PageProps) {
  const { id } = await params;
  const serviceResult = await getServiceById(id);
  const service = serviceResult?.is_active ? toService(serviceResult) : null;

  if (!service || !service.id) {
    notFound();
  }

  return (
    <Suspense fallback={<CheckoutLoadingSkeleton />}>
      <ProviderCheckout service={service} />
    </Suspense>
  );
}

async function ProviderCheckout({ service }: { service: Service }) {
  const [initialPaymentConfig, promoEndAt] = await Promise.all([
    getScalevCheckoutConfig().catch((error) => {
      console.error("[Scalev] Failed to preload single checkout config:", error);
      return getUnavailableScalevCheckoutConfig();
    }),
    getPromoCountdownEndAt(),
  ]);

  return (
    <CheckoutPageClient
      service={service}
      initialPaymentConfig={initialPaymentConfig}
      promoEndAt={promoEndAt}
    />
  );
}
