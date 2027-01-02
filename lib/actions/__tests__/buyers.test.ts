import { beforeEach, describe, expect, test, vi } from "vitest";
import { createFakeDb } from "@/lib/admin/__tests__/fake-db";

const mocks = vi.hoisted(() => ({ requireAdminPermission: vi.fn(), getAdminClient: vi.fn() }));
vi.mock("@/lib/auth/admin-rbac-server", () => ({ requireAdminPermission: mocks.requireAdminPermission }));
vi.mock("@/lib/supabase/admin", () => ({ getAdminClient: mocks.getAdminClient }));

import { findMemberLinkByPhone, getBuyerOrders, getBuyersPage } from "@/lib/actions/buyers";
import { AdminPermission } from "@/lib/auth/admin-rbac";
import { ADMIN_ORDER_SELECT } from "@/lib/payment/order-shape";

const MEMBER_ID = "22222222-2222-4222-8222-222222222222";
const LINK = { id: MEMBER_ID, memberCode: "7KQ2X9", effectiveTier: 2 };
const buyer = (phone: string) => ({
  phone, customer_name: "Rina", customer_email: "rina@example.com",
  order_count: 2, voucher_count: 2, last_order_at: "2026-11-20T04:00:00Z", other_names: null,
});
let db: ReturnType<typeof createFakeDb>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.requireAdminPermission.mockResolvedValue({ userId: "admin-1", role: "STAFF" });
  db = createFakeDb({
    "rpc:list_admin_buyers": { data: [buyer("6281234564471"), buyer("6281200000000")] },
    customers: { data: [{ id: "c1", phone: "6281234564471" }, { id: "c2", phone: "6281200000000" }] },
    member_status: { data: [{ member_id: MEMBER_ID, customer_id: "c1", member_code: "7KQ2X9", effective_tier: 2 }] },
  });
  mocks.getAdminClient.mockReturnValue(db);
});

describe("getBuyersPage", () => {
  test("links members through customers and reads the level from member_status", async () => {
    const page = await getBuyersPage({ page: 1, query: "", filter: "ALL" });
    expect(mocks.requireAdminPermission).toHaveBeenCalledWith(AdminPermission.ORDERS_VIEW);
    expect(page.rows.map((row) => row.member)).toEqual([LINK, null]);
    expect(db.callsFor("customers")).toContainEqual(["in", "phone", ["6281234564471", "6281200000000"]]);
    expect(db.callsFor("member_status")).toContainEqual(["in", "customer_id", ["c1", "c2"]]);
    expect(db.from.mock.calls.flat()).toEqual(["customers", "member_status"]);
  });

  test("skips the member lookup when the page has no buyers", async () => {
    db.results["rpc:list_admin_buyers"] = { data: [] };
    expect((await getBuyersPage({ page: 1, query: "", filter: "ALL" })).rows).toEqual([]);
    expect(db.from).not.toHaveBeenCalled();
  });

  test.each(["customers", "member_status"])("throws when %s fails", async (table) => {
    db.results[table] = { error: { message: "down" } };
    await expect(getBuyersPage({ page: 1, query: "", filter: "ALL" })).rejects.toEqual({ message: "down" });
  });
});

describe("findMemberLinkByPhone", () => {
  test.each(["0812 3456 4471", "006281234564471", "+62 0812 3456 4471"])("finds the customer for %s", async (phone) => {
    await expect(findMemberLinkByPhone(phone)).resolves.toEqual(LINK);
    expect(mocks.requireAdminPermission).toHaveBeenCalledWith(AdminPermission.ORDERS_VIEW);
    expect(db.callsFor("customers")).toContainEqual(["in", "phone", ["6281234564471"]]);
  });

  test("returns null for an unknown or empty phone", async () => {
    await expect(findMemberLinkByPhone("-")).resolves.toBeNull();
    expect(db.from).not.toHaveBeenCalled();
    db.results.customers = { data: [] };
    await expect(findMemberLinkByPhone("081234564471")).resolves.toBeNull();
  });
});

describe("getBuyerOrders", () => {
  test("reads shaped orders newest first", async () => {
    db.results["rpc:list_admin_buyer_orders"] = {
      data: [{
        id: "o1",
        order_items: [{ id: "i1", sort_order: 0, created_at: "t", service_name: "Lama", services: { name: "Baru" }, vouchers: { id: "v1", code: "KSP" } }],
      }],
    };
    const [order] = await getBuyerOrders("081234564471");
    expect(db.rpc).toHaveBeenCalledWith("list_admin_buyer_orders", { buyer_phone: "6281234564471" });
    expect(db.callsFor("rpc:list_admin_buyer_orders")).toEqual([
      ["select", ADMIN_ORDER_SELECT],
      ["order", "created_at", { ascending: false }],
      ["order", "id", { ascending: false }],
    ]);
    expect(order.order_items[0]).toMatchObject({ voucher_id: "v1", services: { name: "Lama" } });
  });

  test("returns no rows for an empty phone", async () => {
    await expect(getBuyerOrders("")).resolves.toEqual([]);
    expect(db.rpc).not.toHaveBeenCalled();
  });
});
