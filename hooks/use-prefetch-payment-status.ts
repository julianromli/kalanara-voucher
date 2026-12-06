"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Warms the status page's JS while the buyer fills in the checkout form, so
 * the navigation after create-payment does not wait on a chunk download.
 */
export function usePrefetchPaymentStatus() {
  const router = useRouter();

  useEffect(() => {
    // Test doubles for the router may not implement prefetch.
    router.prefetch?.("/checkout/success");
  }, [router]);
}
