import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  getAdminClient: vi.fn(),
  requireAdminPermission: vi.fn(),
  logAdminAudit: vi.fn(),
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidateTag: mocks.revalidateTag, revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/auth/admin-rbac-server", () => ({
  requireAdminPermission: mocks.requireAdminPermission,
  logAdminAudit: mocks.logAdminAudit,
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/supabase/admin", () => ({ getAdminClient: mocks.getAdminClient }));

import {
  createService,
  createServiceLocation,
  getAllServices,
  getServiceById,
  getServiceLocations,
  setServiceActiveState,
  updateService,
} from "@/lib/actions/services";
import { AdminPermission, hasPermissionForRole } from "@/lib/auth/admin-rbac";
import { PUBLIC_SERVICES_CACHE_TAG } from "@/lib/cache-tags";
import { CATEGORY, createFakeDb, runningPromotion, serviceRow, type FakeDb } from "@/lib/catalog/__tests__/fakeDb";
import type { ServiceInput } from "@/lib/catalog/types";
import { CATALOG_ERRORS } from "@/lib/catalog/validation";
import { updateServiceScalevMapping } from "@/lib/scalev/serviceWrites";

let db: FakeDb;

function useDb(seed: Parameters<typeof createFakeDb>[0]) {
  db = createFakeDb(seed);
  mocks.getAdminClient.mockReturnValue(db.client);
}

const input: ServiceInput = {
  name: "  Hot Stone  ",
  description: "Batu hangat.",
  duration: 75,
  base_price: 650000,
  list_price: 700000,
  category_id: "cat-1",
  location_id: null,
  image_url: "https://images.unsplash.com/photo-hot-stone",
};
const part = { component_id: "s1", label: null, quantity: 2, duration: null, unit_value: null };
const writes = () => db.calls.filter((c) => c.op !== "select");

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.requireAdminPermission.mockResolvedValue({ userId: "admin-1", email: "a@b.c", role: "SUPER_ADMIN" });
  useDb({ services: [serviceRow(), serviceRow({ id: "s2", name: "Retired", is_active: false })] });
});
afterEach(() => vi.restoreAllMocks());

describe("service reads", () => {
  it("does not expose Scalev mapping writes as Server Actions", async () => {
    expect(await import("@/lib/actions/services")).not.toHaveProperty("updateServiceScalevMapping");
  });

  it("grants service creation and image permissions only to super admins", () => {
    expect(hasPermissionForRole("SUPER_ADMIN", AdminPermission.SERVICES_CREATE)).toBe(true);
    expect(hasPermissionForRole("MANAGER", AdminPermission.SERVICES_CREATE)).toBe(false);
    expect(hasPermissionForRole("MANAGER", AdminPermission.SERVICE_IMAGES_MANAGE)).toBe(false);
  });

  it("reads every service for admins with the service-role client", async () => {
    const services = await getAllServices();
    expect(mocks.requireAdminPermission).toHaveBeenCalledWith(AdminPermission.SERVICES_MANAGE);
    expect(services.map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("never selects the deprecated category column", async () => {
    await getAllServices();
    await getServiceById("s1");
    for (const call of db.calls.filter((c) => c.table === "services")) {
      expect(call.select).not.toMatch(/^\s*\*/);
      expect(call.select).not.toMatch(/(^|[\s,(])category\s*(,|$)/);
    }
  });

  it("returns the price in effect now, even when the stored price is stale", async () => {
    useDb({ services: [serviceRow({ price: 500000 })], ...runningPromotion("s1", 400000) });
    const service = await getServiceById("s1");
    expect(service).toMatchObject({
      price: 400000,
      base_price: 500000,
      compare_at_price: 500000,
      active_promotion_id: "p1",
      promotion: { id: "p1", name: "Flash Sale 1.1" },
      category_relation: CATEGORY,
    });
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("hides inactive services from the public read", async () => {
    expect(await getServiceById("s2")).toBeNull();
  });

  it("keeps inactive linked categories resolvable", async () => {
    useDb({ services: [serviceRow()], service_categories: [{ ...CATEGORY, is_active: false }] });
    expect((await getServiceById("s1"))?.category_relation?.is_active).toBe(false);
  });

  it("fails closed when a read fails", async () => {
    db.failures["service_catalog.select"] = { message: "down" };
    expect(await getServiceById("s1")).toBeNull();
    expect(await getAllServices()).toEqual([]);
  });
});

describe("createService", () => {
  it("writes base_price, ignores unknown fields and revalidates", async () => {
    const result = await createService({ ...input, category: "FACIAL", price: 1, kind: "bundle" } as ServiceInput);
    expect(result).toMatchObject({ ok: true, data: { name: "Hot Stone", price: 650000, compare_at_price: 700000 } });
    const payload = writes()[0].payload!;
    expect(payload).toMatchObject({ base_price: 650000, price: 650000, list_price: 700000 });
    expect(payload).not.toHaveProperty("category");
    expect(payload).not.toHaveProperty("kind");
    expect(mocks.requireAdminPermission).toHaveBeenCalledWith(AdminPermission.SERVICES_CREATE);
    expect(mocks.logAdminAudit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "service.create" }));
    expect(mocks.revalidateTag).toHaveBeenCalledWith(PUBLIC_SERVICES_CACHE_TAG, { expire: 0 });
    for (const path of ["/admin/services", "/", "/checkout/[id]", "/voucher/[id]"]) {
      expect(mocks.revalidatePath).toHaveBeenCalledWith(path, "page");
    }
  });

  it.each<[Partial<ServiceInput>, RegExp]>([
    [{ name: " " }, /Nama layanan wajib/],
    [{ duration: 2000 }, /Durasi/],
    [{ base_price: 0 }, /Harga jual normal/],
    [{ list_price: 100 }, /Harga coret/],
    [{ category_id: "" }, /kategori/],
    [{ image_url: null }, /Gambar layanan wajib/],
    [{ components: [{ ...part, quantity: 1 }] }, /2 sampai 20 sesi/],
    [{ components: [{ ...part, component_id: null }] }, /baris 1/],
    [{ components: [{ ...part, component_id: "missing" }] }, /tidak ditemukan/],
  ])("rejects invalid input %j", async (patch, message) => {
    const result = await createService({ ...input, ...patch });
    expect(result).toEqual({ ok: false, error: expect.stringMatching(message) });
    expect(writes()).toHaveLength(0);
  });

  it("explains a duplicate name", async () => {
    db.failures["services.insert"] = {
      code: "23505",
      message: 'duplicate key value violates unique constraint "services_active_name_unique"',
    };
    expect(await createService(input)).toEqual({ ok: false, error: CATALOG_ERRORS.duplicateName });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("saves bundle contents through save_service_components", async () => {
    const result = await createService({ ...input, components: [part] });
    expect(db.rpcCalls).toEqual([
      { fn: "save_service_components", args: { p_service_id: "new-1", p_components: [part] } },
    ]);
    expect(result).toMatchObject({ ok: true, data: { kind: "bundle", session_count: 2 } });
  });

  it("removes the new service when its contents fail to save", async () => {
    db.failures["rpc.save_service_components"] = { message: "bundle_component_must_be_single" };
    expect(await createService({ ...input, components: [part] })).toEqual({
      ok: false,
      error: CATALOG_ERRORS.componentNotSingle,
    });
    expect(db.tables.services.map((s) => s.id)).toEqual(["s1", "s2"]);
  });
});

describe("updateService", () => {
  it("updates base_price without touching price or category", async () => {
    const result = await updateService("s1", { base_price: 550000, price: 1, category: "FACIAL" } as unknown as ServiceInput);
    expect(result).toMatchObject({ ok: true, data: { price: 550000 } });
    expect(writes()[0].payload).toEqual({ base_price: 550000 });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/services", "page");
  });

  it("checks a new base price against the stored list price", async () => {
    db.tables.services[0].list_price = 600000;
    expect(await updateService("s1", { base_price: 650000 })).toMatchObject({ ok: false });
  });

  it("requires image permission only when the image changes", async () => {
    await updateService("s1", { image_url: "https://images.unsplash.com/photo-1" });
    expect(mocks.requireAdminPermission).toHaveBeenCalledTimes(1);
    await updateService("s1", { image_url: "https://app-id.ufs.sh/f/x.webp" });
    expect(mocks.requireAdminPermission).toHaveBeenLastCalledWith(AdminPermission.SERVICE_IMAGES_MANAGE);
  });

  it("rejects an update that leaves no image", async () => {
    db.tables.services[0].image_url = null;
    expect(await updateService("s1", { name: "Baru" })).toEqual({
      ok: false,
      error: "Gambar layanan wajib diunggah sebelum layanan disimpan.",
    });
    expect(writes()).toHaveLength(0);
  });

  it("reports a missing service", async () => {
    expect(await updateService("nope", { name: "Baru" })).toEqual({ ok: false, error: CATALOG_ERRORS.serviceNotFound });
  });

  it("replaces contents only when they change and can turn a bundle back", async () => {
    await updateService("s2", { components: [part] });
    await updateService("s2", { components: [part], name: "Paket" });
    expect(db.rpcCalls).toHaveLength(1);
    expect(await updateService("s1", { components: [{ ...part, component_id: null, label: "Bebas" }] })).toEqual({
      ok: false,
      error: CATALOG_ERRORS.usedInBundle,
    });
    expect(await updateService("s2", { components: [] })).toMatchObject({ ok: true, data: { kind: "single" } });
  });

  it("restores the fields when contents fail to save", async () => {
    db.failures["rpc.save_service_components"] = { message: "service_used_in_bundle" };
    expect(await updateService("s2", { name: "Paket", components: [part] })).toEqual({
      ok: false,
      error: CATALOG_ERRORS.usedInBundle,
    });
    expect(db.tables.services[1].name).toBe("Retired");
  });
});

describe("setServiceActiveState", () => {
  it.each([true, false])("sets is_active to %s", async (active) => {
    expect(await setServiceActiveState("s1", active)).toMatchObject({ ok: true, data: { is_active: active } });
    expect(mocks.logAdminAudit).toHaveBeenCalledWith(expect.anything(), {
      action: active ? "service.activate" : "service.deactivate",
      target: "s1",
      details: { name: "Balinese Massage" },
    });
  });

  it("explains a name clash on reactivation", async () => {
    db.failures["services.update"] = { message: 'unique constraint "services_active_name_unique"' };
    expect(await setServiceActiveState("s2", true)).toEqual({ ok: false, error: CATALOG_ERRORS.duplicateName });
  });
});

describe("locations", () => {
  it("adds a location and rejects duplicates", async () => {
    useDb({ service_locations: [{ id: "l1", name: "Lantai 1", sort_order: 3 }] });
    expect(await createServiceLocation(" Lantai 2 ")).toMatchObject({ ok: true, data: { name: "Lantai 2", sort_order: 4 } });
    expect(await createServiceLocation("lantai 1")).toEqual({ ok: false, error: "Nama lokasi sudah digunakan." });
    expect(await createServiceLocation("")).toMatchObject({ ok: false });
    expect(await getServiceLocations()).toHaveLength(2);
  });
});

it("updates Scalev mapping with the admin client without requiring admin session", async () => {
  await updateServiceScalevMapping("s1", { scalev_sync_status: "synced" });
  expect(mocks.requireAdminPermission).not.toHaveBeenCalled();
  expect(writes()[0].payload).toEqual({ scalev_sync_status: "synced" });
  expect(mocks.revalidateTag).toHaveBeenCalledWith(PUBLIC_SERVICES_CACHE_TAG, "max");
});
