import { beforeEach, describe, expect, test, vi } from "vitest";

const { rpcMock } = vi.hoisted(() => ({ rpcMock: vi.fn() }));

vi.mock("@/lib/supabase/admin", () => ({
  getAdminClient: () => ({ rpc: rpcMock }),
}));

import { issueOrderVouchers } from "@/lib/payment/voucher-writes";

describe("issueOrderVouchers", () => {
  beforeEach(() => vi.clearAllMocks());

  test("returns the vouchers the database issued for the order", async () => {
    rpcMock.mockResolvedValue({ data: [{ id: "voucher-1" }], error: null });

    await expect(issueOrderVouchers("order-1")).resolves.toEqual([{ id: "voucher-1" }]);
    expect(rpcMock).toHaveBeenCalledWith("issue_order_vouchers", { p_order_id: "order-1" });
  });

  test("throws when the database refuses", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const error = { message: "order_not_paid" };
    rpcMock.mockResolvedValue({ data: null, error });

    await expect(issueOrderVouchers("order-1")).rejects.toMatchObject({
      message: "Failed to create voucher in database",
      cause: error,
    });
  });
});
