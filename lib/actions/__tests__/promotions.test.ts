import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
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
vi.mock("@/lib/supabase/admin", () => ({ getAdminClient: mocks.getAdminClient }));

import { getPromotionAdminData, savePromotion, setPromotionActiveState } from "@/lib/actions/promotions";
import { AdminPermission } from "@/lib/auth/admin-rbac";
import { PUBLIC_SERVICES_CACHE_TAG } from "@/lib/cache-tags";
import { createFakeDb, runningPromotion, serviceRow, type FakeDb } from "@/lib/catalog/__tests__/fakeDb";
import type { PromotionInput } from "@/lib/catalog/types";

let db: FakeDb;
const hours = (n: number) => new Date(Date.now() + n * 3_600_000).toISOString();
const input = (patch: Partial<PromotionInput> = {}): PromotionInput => ({
  name: "Promo Baru",
  starts_at: hours(-1),
  ends_at: hours(24),
  is_active: true,
  prices: [{ service_id: "s1", sale_price: 450000 }],
  ...patch,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.requireAdminPermission.mockResolvedValue({ userId: "admin-1" });
  db = createFakeDb({ services: [serviceRow()], ...runningPromotion() });
  mocks.getAdminClient.mockReturnValue(db.client);
});
afterEach(() => vi.restoreAllMocks());

describe("promotion actions", () => {
  it("lists promotions with their status", async () => {
    const data = await getPromotionAdminData();
    expect(mocks.requireAdminPermission).toHaveBeenCalledWith(AdminPermission.SERVICES_MANAGE);
    expect(data.promotions[0]).toMatchObject({ id: "p1", status: "running", prices: [{ service_id: "s1" }] });
    expect(data.services[0]).toMatchObject({ id: "s1", base_price: 500000 });
  });

  it("refuses callers without permission", async () => {
    mocks.requireAdminPermission.mockRejectedValue(new Error("Forbidden"));
    await expect(savePromotion(null, input())).rejects.toThrow("Forbidden");
    await expect(setPromotionActiveState("p1", false)).rejects.toThrow("Forbidden");
    await expect(getPromotionAdminData()).rejects.toThrow("Forbidden");
    expect(mocks.getAdminClient).not.toHaveBeenCalled();
  });

  it("creates through save_promotion and revalidates the catalog", async () => {
    const value = input();
    expect(await savePromotion(null, value)).toMatchObject({ ok: true });
    expect(db.rpcCalls).toEqual([
      {
        fn: "save_promotion",
        args: {
          p_id: null,
          p_name: "Promo Baru",
          p_starts_at: value.starts_at,
          p_ends_at: value.ends_at,
          p_is_active: true,
          p_prices: value.prices,
          p_actor_id: "admin-1",
        },
      },
    ]);
    expect(mocks.revalidateTag).toHaveBeenCalledWith(PUBLIC_SERVICES_CACHE_TAG, { expire: 0 });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/promotions", "page");
  });

  it("edits an existing promotion", async () => {
    await savePromotion("p1", input());
    expect(db.rpcCalls[0].args.p_id).toBe("p1");
    expect(mocks.logAdminAudit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: "promotion.update" }));
  });

  it.each<[Partial<PromotionInput>, RegExp]>([
    [{ name: "" }, /Nama promosi/],
    [{ starts_at: "2027-01-01T10:00" }, /Waktu mulai/],
    [{ ends_at: hours(-2) }, /setelah waktu mulai/],
    [{ starts_at: hours(-5), ends_at: hours(-2) }, /sudah lewat/],
    [{ prices: [] }, /minimal satu/],
    [{ prices: [{ service_id: "s1", sale_price: 500000 }] }, /Balinese Massage/],
    [{ prices: [{ service_id: "x", sale_price: 10 }] }, /tidak ditemukan/],
  ])("rejects %j", async (patch, message) => {
    expect(await savePromotion(null, input(patch))).toEqual({ ok: false, error: expect.stringMatching(message) });
    expect(db.rpcCalls).toHaveLength(0);
  });

  it("maps database errors", async () => {
    db.failures["rpc.save_promotion"] = { message: "promotion_not_found" };
    expect(await savePromotion("gone", input())).toEqual({ ok: false, error: "Promosi tidak ditemukan." });
    expect(mocks.revalidateTag).not.toHaveBeenCalled();
  });

  it("deactivates even when a sale price is no longer below base", async () => {
    db.tables.services[0].base_price = 300000;
    expect(await setPromotionActiveState("p1", false)).toMatchObject({ ok: true });
    expect(db.tables.promotions[0].is_active).toBe(false);
    expect(mocks.revalidateTag).toHaveBeenCalled();
    expect(await setPromotionActiveState("p1", true)).toMatchObject({ ok: false });
  });

  it("reactivates through save_promotion", async () => {
    db.tables.promotions[0].is_active = false;
    expect(await setPromotionActiveState("p1", true)).toMatchObject({ ok: true });
    expect(db.rpcCalls[0].args).toMatchObject({ p_id: "p1", p_is_active: true });
  });
});
