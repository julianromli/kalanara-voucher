import { beforeEach, describe, expect, test, vi } from "vitest";
import type { PaymentStatus } from "@/lib/database.types";

const mocks = vi.hoisted(() => ({
  requireAdminPermission: vi.fn(),
  logAdminAudit: vi.fn(),
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
  update: vi.fn(),
  eq: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidateTag: mocks.revalidateTag,
  revalidatePath: mocks.revalidatePath,
}));

vi.mock("@/lib/auth/admin-rbac-server", () => ({
  requireAdminPermission: mocks.requireAdminPermission,
  logAdminAudit: mocks.logAdminAudit,
}));

vi.mock("@/lib/supabase/admin", () => ({
  getAdminClient: () => ({
    from: () => ({ update: mocks.update }),
  }),
}));

vi.mock("@/lib/scalev/mappers", () => ({
  mapScalevPaymentMethodToLocal: vi.fn(() => "BANK_TRANSFER"),
}));

import { updateOrderStatus } from "@/lib/actions/orders";

const ORDER_ID = "11111111-1111-4111-8111-111111111111";

describe("updateOrderStatus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireAdminPermission.mockResolvedValue({
      userId: "admin-1",
      email: "admin@kalanaraspa.com",
      role: "MANAGER",
    });
    mocks.update.mockReturnValue({ eq: mocks.eq });
    mocks.eq.mockResolvedValue({ error: null });
  });

  test("updates the status and revalidates the purchases and dashboard pages", async () => {
    await expect(updateOrderStatus(ORDER_ID, "COMPLETED")).resolves.toBe(true);

    expect(mocks.update).toHaveBeenCalledWith({ payment_status: "COMPLETED" });
    expect(mocks.eq).toHaveBeenCalledWith("id", ORDER_ID);
    expect(mocks.revalidateTag).toHaveBeenCalledWith("dashboard-stats", "max");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/purchases", "page");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/dashboard", "page");
  });

  test("rejects a malformed order id without touching the database", async () => {
    await expect(updateOrderStatus("order-1", "COMPLETED")).resolves.toBe(false);

    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  test("rejects a status outside the allow-list", async () => {
    await expect(
      updateOrderStatus(ORDER_ID, "PAID" as PaymentStatus),
    ).resolves.toBe(false);

    expect(mocks.update).not.toHaveBeenCalled();
  });

  test("checks the payment-status permission before validating input", async () => {
    mocks.requireAdminPermission.mockRejectedValue(
      Object.assign(new Error("Forbidden"), { status: 403 }),
    );

    await expect(updateOrderStatus("order-1", "COMPLETED")).rejects.toMatchObject({
      status: 403,
    });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  test("does not revalidate when the update fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.eq.mockResolvedValue({ error: { message: "boom" } });

    await expect(updateOrderStatus(ORDER_ID, "COMPLETED")).resolves.toBe(false);
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});
