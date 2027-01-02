import { describe, expect, test, vi } from "vitest";

vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
}));

vi.mock("@/lib/auth/admin-rbac-server", () => ({
  logAdminAudit: vi.fn(),
  requireAdminPermission: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  getAdminClient: () => ({
    from: vi.fn(),
  }),
}));

describe("createPendingOrder", () => {
  test("does not expose unrestricted payment writes as Server Actions", async () => {
    const orderActions = await import("@/lib/actions/orders");

    expect(orderActions).not.toHaveProperty("createOrder");
    expect(orderActions).not.toHaveProperty("createPendingOrder");
    expect(orderActions).not.toHaveProperty("createPendingOrderItems");
    expect(orderActions).not.toHaveProperty("createCheckoutOrder");
    expect(orderActions).not.toHaveProperty("updateOrderPaymentStatus");
    expect(orderActions).not.toHaveProperty("updateOrderGatewayData");
    expect(orderActions).not.toHaveProperty("markOrderFailedFromGateway");
    expect(orderActions).not.toHaveProperty("updateOrderVoucherId");
    expect(orderActions).not.toHaveProperty("updateOrderItemVoucherId");
  });
});
