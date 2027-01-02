"use client";

import { useEffect } from "react";
import type { Service } from "@/lib/types";
import { cartPriceFields, useCartStore } from "@/store/cart-store";

interface CartPriceSyncProps {
  services: Service[];
}

/** Brings prices saved in the cart in line with the catalog on screen. */
export function CartPriceSync({ services }: CartPriceSyncProps) {
  const syncPrices = useCartStore((state) => state.syncPrices);

  useEffect(() => {
    syncPrices(services.map((service) => ({ id: service.id, ...cartPriceFields(service) })));
  }, [services, syncPrices]);

  return null;
}
