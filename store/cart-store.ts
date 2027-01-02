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
  /** Regular price, restored when the promotion behind `price` ends. */
  basePrice?: number;
  promotionEndsAt?: string;
}

/** The current price of one catalog service, for refreshing saved items. */
export type CartPriceUpdate = Pick<
  CartServiceSnapshot,
  "id" | "price" | "basePrice" | "promotionEndsAt"
>;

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
  syncPrices: (updates: CartPriceUpdate[]) => void;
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

export function cartPriceFields(service: Service | CartServiceSnapshot): Omit<CartPriceUpdate, "id"> {
  if ("category" in service) {
    return {
      price: service.price,
      ...(service.promotion && service.basePrice
        ? { basePrice: service.basePrice, promotionEndsAt: service.promotion.endsAt }
        : {}),
    };
  }
  return {
    price: service.price,
    ...(service.promotionEndsAt
      ? { basePrice: service.basePrice, promotionEndsAt: service.promotionEndsAt }
      : {}),
  };
}

function withPrice(
  service: CartServiceSnapshot,
  update: Omit<CartPriceUpdate, "id">
): CartServiceSnapshot {
  const next = { ...service };
  delete next.basePrice;
  delete next.promotionEndsAt;
  return { ...next, ...update };
}

function expirePromotion(service: CartServiceSnapshot, now: number): CartServiceSnapshot {
  if (!service.promotionEndsAt || !service.basePrice) return service;
  return Date.parse(service.promotionEndsAt) <= now
    ? withPrice(service, { price: service.basePrice })
    : service;
}

/** Returns the same array when nothing changed, so subscribers stay quiet. */
function mapPrices(
  items: CartItem[],
  next: (service: CartServiceSnapshot) => CartServiceSnapshot
): CartItem[] {
  let changed = false;
  const mapped = items.map((item) => {
    const service = next(item.service);
    if (
      service === item.service ||
      (service.price === item.service.price &&
        service.promotionEndsAt === item.service.promotionEndsAt &&
        service.basePrice === item.service.basePrice)
    ) {
      return item;
    }
    changed = true;
    return { ...item, service };
  });
  return changed ? mapped : items;
}

function toCartServiceSnapshot(service: Service | CartServiceSnapshot): CartServiceSnapshot {
  return {
    id: service.id,
    name: service.name,
    description: service.description,
    duration: service.duration,
    ...cartPriceFields(service),
    image: service.image,
    categoryName:
      "category" in service
        ? service.category?.name
        : service.categoryName,
  };
}

export const useCartStore = create<CartState>()(
  persist(
    (rawSet, get) => {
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
          const now = Date.now();
          const item = {
            id: createCartItemId(),
            service: expirePromotion(toCartServiceSnapshot(service), now),
          };
          const latest = cartPriceFields(item.service);

          set((state) => ({
            items: [
              ...mapPrices(state.items, (saved) =>
                saved.id === item.service.id ? withPrice(saved, latest) : expirePromotion(saved, now)
              ),
              item,
            ],
          }));
          return item;
        },
        syncPrices: (updates) => {
          const now = Date.now();
          const byId = new Map(updates.map(({ id, ...update }) => [id, update]));
          ensureCartHydrated();
          const current = get().items;
          const items = mapPrices(current, (saved) => {
            const update = byId.get(saved.id);
            return expirePromotion(update ? withPrice(saved, update) : saved, now);
          });
          if (items !== current) set({ items });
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
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<CartState>;
        const now = Date.now();
        return {
          ...current,
          ...saved,
          items: mapPrices(saved.items ?? current.items, (service) => expirePromotion(service, now)),
        };
      },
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
