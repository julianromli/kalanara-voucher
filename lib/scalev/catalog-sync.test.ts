import { beforeEach, describe, expect, test, vi } from "vitest";
import type { Service } from "@/lib/database.types";

const mocks = vi.hoisted(() => ({
  getScalevProduct: vi.fn(),
  updateScalevProduct: vi.fn(),
  createScalevProduct: vi.fn(),
  attachProductToScalevStore: vi.fn(),
  listScalevProducts: vi.fn(),
  updateServiceScalevMapping: vi.fn(),
}));

vi.mock("@/lib/scalev/client", () => ({
  getScalevProduct: mocks.getScalevProduct,
  updateScalevProduct: mocks.updateScalevProduct,
  createScalevProduct: mocks.createScalevProduct,
  attachProductToScalevStore: mocks.attachProductToScalevStore,
  listScalevProducts: mocks.listScalevProducts,
}));

vi.mock("@/lib/actions/services", () => ({
  getActiveServicesForScalevSync: vi.fn(),
}));

vi.mock("@/lib/scalev/serviceWrites", () => ({
  updateServiceScalevMapping: mocks.updateServiceScalevMapping,
}));

const service = {
  id: "service-1",
  name: "Balinese Massage",
  price: 450000,
  description: null,
  image_url: null,
  duration: 60,
  scalev_product_id: 11,
  scalev_variant_id: 22,
  scalev_variant_unique_id: "variant-unique-1",
} as unknown as Service;

function scalevProduct(overrides: { name?: string; price?: number | string } = {}) {
  return {
    id: 11,
    name: overrides.name ?? "Balinese Massage",
    variants: [
      {
        id: 22,
        unique_id: "variant-unique-1",
        name: "Balinese Massage Voucher",
        price: overrides.price ?? 450000,
        weight: 1,
      },
    ],
  };
}

describe("ensureScalevServiceMapping", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("reuses a mapped product that already matches, with no Scalev or DB writes", async () => {
    const { ensureScalevServiceMapping } = await import(
      "@/lib/scalev/catalog-sync"
    );
    mocks.getScalevProduct.mockResolvedValue(scalevProduct());

    const mapping = await ensureScalevServiceMapping(service);

    expect(mapping.primaryVariant.unique_id).toBe("variant-unique-1");
    expect(mocks.getScalevProduct).toHaveBeenCalledOnce();
    expect(mocks.updateScalevProduct).not.toHaveBeenCalled();
    expect(mocks.updateServiceScalevMapping).not.toHaveBeenCalled();
  });

  test("treats a numeric-string Scalev price as equal", async () => {
    const { ensureScalevServiceMapping } = await import(
      "@/lib/scalev/catalog-sync"
    );
    mocks.getScalevProduct.mockResolvedValue(scalevProduct({ price: "450000.00" }));

    await ensureScalevServiceMapping(service);

    expect(mocks.updateScalevProduct).not.toHaveBeenCalled();
  });

  test("pushes a changed price to Scalev before the order is created", async () => {
    const { ensureScalevServiceMapping } = await import(
      "@/lib/scalev/catalog-sync"
    );
    const updated = {
      product: scalevProduct({ price: 500000 }),
      primaryVariant: scalevProduct({ price: 500000 }).variants[0],
    };
    mocks.getScalevProduct.mockResolvedValue(scalevProduct({ price: 400000 }));
    mocks.updateScalevProduct.mockResolvedValue(updated);

    const mapping = await ensureScalevServiceMapping({
      ...service,
      price: 500000,
    } as Service);

    expect(mocks.updateScalevProduct).toHaveBeenCalledOnce();
    expect(mocks.updateServiceScalevMapping).toHaveBeenCalledOnce();
    expect(mapping).toBe(updated);
  });

  test("pushes a renamed service to Scalev", async () => {
    const { ensureScalevServiceMapping } = await import(
      "@/lib/scalev/catalog-sync"
    );
    const updated = {
      product: scalevProduct(),
      primaryVariant: scalevProduct().variants[0],
    };
    mocks.getScalevProduct.mockResolvedValue(scalevProduct({ name: "Old name" }));
    mocks.updateScalevProduct.mockResolvedValue(updated);

    await ensureScalevServiceMapping(service);

    expect(mocks.updateScalevProduct).toHaveBeenCalledOnce();
  });
});
