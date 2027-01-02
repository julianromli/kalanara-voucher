import type { Service } from "@/lib/types";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { CartItem } from "@/store/cart-store";
import { useCartStore } from "@/store/cart-store";

function createCartItem(id: string, serviceId: string): CartItem {
  return {
    id,
    service: {
      id: serviceId,
      name: `Service ${serviceId}`,
      description: "Voucher spa",
      duration: 60,
      price: 100000,
    },
  };
}

describe("useCartStore", () => {
  beforeEach(() => {
    localStorage.clear();
    useCartStore.setState({ items: [], pendingCheckout: null });
  });

  test("completes pending checkout without removing unrelated items", () => {
    useCartStore.setState({
      items: [
        createCartItem("cart-1", "service-1"),
        createCartItem("cart-2", "service-2"),
        createCartItem("cart-3", "service-3"),
      ],
      pendingCheckout: null,
    });

    useCartStore.getState().startPendingCheckout("KSP-123", ["cart-1", "cart-3", "cart-1"]);
    useCartStore.getState().completePendingCheckout("KSP-123");

    expect(useCartStore.getState().pendingCheckout).toBeNull();
    expect(useCartStore.getState().items.map((item) => item.id)).toEqual(["cart-2"]);
  });

  test("does not clear pending checkout for a different order id", () => {
    useCartStore.setState({
      items: [createCartItem("cart-1", "service-1")],
      pendingCheckout: {
        paymentOrderId: "KSP-123",
        cartItemIds: ["cart-1"],
      },
    });

    useCartStore.getState().clearPendingCheckout("KSP-999");

    expect(useCartStore.getState().pendingCheckout).toEqual({
      paymentOrderId: "KSP-123",
      cartItemIds: ["cart-1"],
    });
  });
});

describe("cart hydration", () => {
  test("skips the localStorage read on first render, then loads the saved cart", async () => {
    vi.resetModules();
    const fresh = await import("@/store/cart-store");
    localStorage.setItem(
      "kalanara-cart",
      JSON.stringify({
        state: { items: [createCartItem("saved-1", "service-1")], pendingCheckout: null },
        version: 0,
      })
    );

    expect(fresh.useCartStore.getState().items).toEqual([]);
    const { result } = renderHook(() => fresh.useCartHydrated());
    await act(async () => {});

    expect(result.current).toBe(true);
    expect(fresh.useCartStore.getState().items.map((item) => item.id)).toEqual(["saved-1"]);
  });

  test("loads the saved cart before the first change is written", async () => {
    vi.resetModules();
    const fresh = await import("@/store/cart-store");
    localStorage.setItem(
      "kalanara-cart",
      JSON.stringify({
        state: { items: [createCartItem("saved-1", "service-1")], pendingCheckout: null },
        version: 0,
      })
    );

    fresh.useCartStore.getState().removeItem("missing");

    expect(fresh.useCartStore.getState().items.map((item) => item.id)).toEqual(["saved-1"]);
  });
});

describe("cart prices", () => {
  const promo = (endsAt: string): Service => ({
    id: "s1",
    name: "Me Time",
    description: "",
    duration: 90,
    price: 180000,
    basePrice: 200000,
    category: { id: "c", slug: "c", name: "C", isActive: true },
    image: "",
    promotion: { id: "p", name: "Promo", endsAt },
    sessionCount: 2,
  });
  const future = new Date(Date.now() + 3_600_000).toISOString();
  const past = new Date(Date.now() - 1000).toISOString();

  beforeEach(() => {
    localStorage.clear(); // pragma: allowlist secret
    useCartStore.setState({ items: [], pendingCheckout: null });
  });

  test("keeps the promotion end and regular price", () => {
    const item = useCartStore.getState().addItem(promo(future));
    expect(item.service).toMatchObject({ price: 180000, basePrice: 200000, promotionEndsAt: future });
  });

  test("restores the regular price after the promotion ends", async () => {
    const saved = { ...createCartItem("c1", "s1") };
    saved.service = { ...saved.service, price: 180000, basePrice: 200000, promotionEndsAt: past };
    localStorage.setItem("kalanara-cart", JSON.stringify({ state: { items: [saved], pendingCheckout: null }, version: 0 })); // pragma: allowlist secret
    await useCartStore.persist.rehydrate();
    const [item] = useCartStore.getState().items;
    expect(item.service.price).toBe(200000);
    expect(item.service).not.toHaveProperty("promotionEndsAt");
  });

  test("refreshes saved prices from the catalog", () => {
    useCartStore.setState({ items: [createCartItem("c1", "s1"), createCartItem("c2", "s2")] });
    useCartStore.getState().addItem(promo(future));
    expect(useCartStore.getState().items[0].service.price).toBe(180000);

    useCartStore.getState().syncPrices([{ id: "s1", price: 200000 }]);
    const items = useCartStore.getState().items;
    expect(items.map((i) => i.service.price)).toEqual([200000, 100000, 200000]);
    expect(items[0].service).not.toHaveProperty("basePrice");

    useCartStore.getState().syncPrices([{ id: "s1", price: 200000 }]);
    expect(useCartStore.getState().items).toBe(items);
  });
});
