"use client";

import { useEffect, useSyncExternalStore } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { Service } from "@/lib/types";

export interface CartServiceSnapshot {
  id: string;
  name: string;
  description: string;
  duration: number;
  price: number;
  image?: string;
  categoryName?: string;
}

export interface CartItem {
  id: string;
  service: CartServiceSnapshot;
}

export interface PendingCheckoutSession {
  paymentOrderId: string;
  cartItemIds: string[];
}

interface CartState {
  items: CartItem[];
  pendingCheckout: PendingCheckoutSession | null;
  addItem: (service: Service | CartServiceSnapshot) => CartItem;
  removeItem: (itemId: string) => void;
  startPendingCheckout: (paymentOrderId: string, cartItemIds: string[]) => void;
  completePendingCheckout: (paymentOrderId: string) => void;
  clearPendingCheckout: (paymentOrderId?: string) => void;
}

function createCartItemId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function toCartServiceSnapshot(service: Service | CartServiceSnapshot): CartServiceSnapshot {
  return {
    id: service.id,
    name: service.name,
    description: service.description,
    duration: service.duration,
    price: service.price,
    image: service.image,
    categoryName:
      "category" in service
        ? service.category?.name
        : service.categoryName,
  };
}

export const useCartStore = create<CartState>()(
  persist(
    (rawSet) => {
      // The store skips automatic hydration (see below), so make sure the
      // saved cart is loaded before any change is written back over it.
      const set = ((...args: Parameters<typeof rawSet>) => {
        ensureCartHydrated();
        rawSet(...args);
      }) as typeof rawSet;
      return {
        items: [],
        pendingCheckout: null,
        addItem: (service) => {
          const item = {
            id: createCartItemId(),
            service: toCartServiceSnapshot(service),
          };

          set((state) => ({ items: [...state.items, item] }));
          return item;
        },
        removeItem: (itemId) => {
          set((state) => ({
            items: state.items.filter((item) => item.id !== itemId),
          }));
        },
        startPendingCheckout: (paymentOrderId, cartItemIds) => {
          const uniqueCartItemIds = [...new Set(cartItemIds)];
          set({
            pendingCheckout: {
              paymentOrderId,
              cartItemIds: uniqueCartItemIds,
            },
          });
        },
        completePendingCheckout: (paymentOrderId) => {
          set((state) => {
            if (state.pendingCheckout?.paymentOrderId !== paymentOrderId) {
              return {};
            }

            const pendingCartItemIds = new Set(state.pendingCheckout.cartItemIds);
            return {
              items: state.items.filter((item) => !pendingCartItemIds.has(item.id)),
              pendingCheckout: null,
            };
          });
        },
        clearPendingCheckout: (paymentOrderId) => {
          set((state) => {
            if (
              paymentOrderId &&
              state.pendingCheckout?.paymentOrderId !== paymentOrderId
            ) {
              return {};
            }

            return { pendingCheckout: null };
          });
        },
      };
    },
    {
      name: "kalanara-cart",
      // Read localStorage after mount, not during the first client render, so
      // server and client HTML match. useCartHydrated() triggers the read.
      skipHydration: true,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        items: state.items,
        pendingCheckout: state.pendingCheckout,
      }),
    }
  )
);

function ensureCartHydrated() {
  if (typeof window === "undefined" || useCartStore.persist.hasHydrated()) return;
  // localStorage is synchronous, so the saved state is applied before this returns.
  void useCartStore.persist.rehydrate();
}

function subscribeCartHydration(onChange: () => void) {
  return useCartStore.persist.onFinishHydration(onChange);
}

function getCartHydrated() {
  return useCartStore.persist.hasHydrated();
}

function getServerCartHydrated() {
  return false;
}

/**
 * Loads the saved cart once after mount and reports whether it has been
 * loaded. Render cart contents (counts, lists) only once this is true; the
 * server and the first client render both see an empty cart.
 */
export function useCartHydrated(): boolean {
  const hydrated = useSyncExternalStore(
    subscribeCartHydration,
    getCartHydrated,
    getServerCartHydrated,
  );

  useEffect(() => {
    ensureCartHydrated();
  }, []);

  return hydrated;
}
