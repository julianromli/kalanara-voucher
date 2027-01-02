import { beforeEach, describe, expect, test, vi } from "vitest";
import { createFakeDb } from "@/lib/admin/__tests__/fake-db";
import { AdminPermission } from "@/lib/auth/admin-rbac";
import type { PaymentStatus } from "@/lib/database.types";

const mocks = vi.hoisted(() => ({
  requireAdminPermission: vi.fn(),
  logAdminAudit: vi.fn(),
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
  getAdminClient: vi.fn(),
  getOrderForStatusById: vi.fn(),
  createVoucherOnPaymentSuccess: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidateTag: mocks.revalidateTag,
  revalidatePath: mocks.revalidatePath,
}));
vi.mock("@/lib/auth/admin-rbac-server", () => ({
  requireAdminPermission: mocks.requireAdminPermission,
  logAdminAudit: mocks.logAdminAudit,
}));
vi.mock("@/lib/supabase/admin", () => ({ getAdminClient: mocks.getAdminClient }));
vi.mock("@/lib/payment/order-status-reads", () => ({ getOrderForStatusById: mocks.getOrderForStatusById }));
vi.mock("@/lib/payment/voucher-service", () => ({
  createVoucherOnPaymentSuccess: mocks.createVoucherOnPaymentSuccess,
}));

import {
  getAdminOrderById,
  getOrderStatusHistory,
  setOrderArchived,
  updateOrderStatus,
} from "@/lib/actions/orders";

const ORDER_ID = "11111111-1111-4111-8111-111111111111";
const order = { id: ORDER_ID, payment_status: "COMPLETED" };
let db: ReturnType<typeof createFakeDb>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  db = createFakeDb({
    "rpc:admin_set_order_status": { data: { status: "ok", previous_status: "PENDING" } },
    "rpc:set_order_archived": { data: { status: "ok" } },
  });
  mocks.getAdminClient.mockReturnValue(db);
  mocks.requireAdminPermission.mockResolvedValue({ userId: "admin-1", email: "admin@kalanaraspa.com", role: "MANAGER" });
  mocks.getOrderForStatusById.mockResolvedValue(order);
  mocks.createVoucherOnPaymentSuccess.mockResolvedValue({ success: true });
});

describe("updateOrderStatus", () => {
  test("marks paid through the RPC, then delivers the vouchers", async () => {
    await expect(updateOrderStatus(ORDER_ID, "COMPLETED")).resolves.toEqual({
      success: true,
      message: "Status pembayaran diperbarui.",
    });
    expect(db.rpc).toHaveBeenCalledWith("admin_set_order_status", {
      p_order_id: ORDER_ID, p_status: "COMPLETED", p_actor_id: "admin-1", p_reason: null,
    });
    expect(mocks.getOrderForStatusById).toHaveBeenCalledWith(ORDER_ID);
    expect(mocks.createVoucherOnPaymentSuccess).toHaveBeenCalledWith(order);
    expect(db.rpc.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.getOrderForStatusById.mock.invocationCallOrder[0],
    );
    expect(mocks.revalidateTag).toHaveBeenCalledWith("dashboard-stats", "max");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/purchases", "page");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/vouchers", "page");
  });

  test("keeps the paid status and warns when delivery fails", async () => {
    mocks.createVoucherOnPaymentSuccess.mockResolvedValueOnce({ success: false, error: "x" });
    await expect(updateOrderStatus(ORDER_ID, "COMPLETED")).resolves.toMatchObject({ success: true, warning: true });
    mocks.getOrderForStatusById.mockRejectedValueOnce(new Error("down"));
    await expect(updateOrderStatus(ORDER_ID, "COMPLETED")).resolves.toMatchObject({ success: true, warning: true });
    expect(mocks.revalidatePath).toHaveBeenCalled();
  });

  test("a refund passes the reason and delivers nothing", async () => {
    const result = await updateOrderStatus(ORDER_ID, "REFUNDED", "Salah beli");
    expect(result.success).toBe(true);
    expect(db.rpc).toHaveBeenCalledWith("admin_set_order_status", expect.objectContaining({ p_status: "REFUNDED", p_reason: "Salah beli" }));
    expect(mocks.createVoucherOnPaymentSuccess).not.toHaveBeenCalled();
  });

  test("rejects malformed input without touching the database", async () => {
    expect((await updateOrderStatus("order-1", "COMPLETED")).success).toBe(false);
    expect((await updateOrderStatus(ORDER_ID, "PAID" as PaymentStatus)).success).toBe(false);
    expect((await updateOrderStatus(ORDER_ID, "PENDING")).success).toBe(false);
    expect((await updateOrderStatus(ORDER_ID, "REFUNDED", "x".repeat(201))).success).toBe(false);
    expect(db.rpc).not.toHaveBeenCalled();
  });

  test("checks the payment-status permission before validating input", async () => {
    mocks.requireAdminPermission.mockRejectedValue(Object.assign(new Error("Forbidden"), { status: 403 }));
    await expect(updateOrderStatus("order-1", "COMPLETED")).rejects.toMatchObject({ status: 403 });
    expect(mocks.requireAdminPermission).toHaveBeenCalledWith(AdminPermission.ORDERS_UPDATE_PAYMENT_STATUS);
    expect(db.rpc).not.toHaveBeenCalled();
  });

  test.each([
    { data: { status: "transition_rejected" } },
    { data: { status: "no_items" } },
    { error: { message: "boom" } },
  ])("does nothing more when the RPC refuses (%o)", async (result) => {
    db.results["rpc:admin_set_order_status"] = result;
    expect((await updateOrderStatus(ORDER_ID, "COMPLETED")).success).toBe(false);
    expect(mocks.createVoucherOnPaymentSuccess).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});

describe("setOrderArchived", () => {
  test("needs the hard delete permission", async () => {
    expect((await setOrderArchived(ORDER_ID, true)).success).toBe(true);
    expect(mocks.requireAdminPermission).toHaveBeenCalledWith(AdminPermission.ORDERS_DELETE_HARD);
    expect(db.rpc).toHaveBeenCalledWith("set_order_archived", {
      p_order_id: ORDER_ID, p_archived: true, p_actor_id: "admin-1",
    });
  });

  test("explains that unpaid orders cannot be archived", async () => {
    db.results["rpc:set_order_archived"] = { data: { status: "not_paid" } };
    await expect(setOrderArchived(ORDER_ID, true)).resolves.toEqual({
      success: false,
      message: "Hanya pembelian lunas atau dikembalikan yang bisa diarsipkan.",
    });
  });
});

describe("order reads", () => {
  test("shapes one order from its relations", async () => {
    db.results.orders = { data: { id: ORDER_ID, payment: { provider: "scalev", method_code: "qris" }, order_items: [] } };
    await expect(getAdminOrderById(ORDER_ID)).resolves.toMatchObject({ id: ORDER_ID, payment_type: "qris" });
    await expect(getAdminOrderById("nope")).resolves.toBeNull();
  });

  test("returns the status history with actor names", async () => {
    db.results.order_status_events = {
      data: [{ id: "e1", from_status: "PENDING", to_status: "COMPLETED", source: "admin", reason: null, created_at: "t", actor: { display_name: "Sari" } }],
    };
    await expect(getOrderStatusHistory(ORDER_ID)).resolves.toEqual([
      { id: "e1", fromStatus: "PENDING", toStatus: "COMPLETED", source: "admin", actorName: "Sari", reason: null, createdAt: "t" },
    ]);
    expect(mocks.requireAdminPermission).toHaveBeenCalledWith(AdminPermission.ORDERS_VIEW);
  });

  test("orders events that share a timestamp by lifecycle", async () => {
    const at = "2027-01-02T12:00:00.123456+00:00";
    db.results.order_status_events = {
      data: [
        { id: "created", from_status: null, to_status: "PENDING", created_at: at },
        { id: "paid", from_status: "PENDING", to_status: "COMPLETED", created_at: at },
      ],
    };
    expect((await getOrderStatusHistory(ORDER_ID)).map((event) => event.id)).toEqual(["paid", "created"]);
  });
});
