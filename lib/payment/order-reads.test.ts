import { beforeEach, describe, expect, test, vi } from "vitest";

const { orMock, limitMock, eqMock, orderMock } = vi.hoisted(() => ({
  orMock: vi.fn(),
  limitMock: vi.fn(),
  eqMock: vi.fn(),
  orderMock: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  getAdminClient: () => ({
    from: () => ({
      select: () => ({ or: orMock, eq: eqMock }),
    }),
  }),
}));

import { findOrderByScalevReferences, getOrderItemsByOrderId } from "@/lib/payment/order-reads";

describe("findOrderByScalevReferences", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    orMock.mockReturnValue({ limit: limitMock });
    limitMock.mockResolvedValue({ data: [], error: null });
  });

  test("looks up every reference in one quoted or() query", async () => {
    await findOrderByScalevReferences({
      scalevOrderPk: "pk-1",
      pgReferenceId: 'pg,"1"',
      scalevOrderId: null,
    });

    expect(orMock).toHaveBeenCalledTimes(1);
    expect(orMock).toHaveBeenCalledWith(
      'scalev_order_pk.eq."pk-1",scalev_pg_reference_id.eq."pg,\\"1\\""'
    );
  });

  test("prefers the Scalev order pk, then the pg reference, then the order id", async () => {
    limitMock.mockResolvedValue({
      data: [
        { id: "by-order-id", scalev_order_id: "ord-1" },
        { id: "by-pg", scalev_pg_reference_id: "pg-1" },
      ],
      error: null,
    });

    await expect(
      findOrderByScalevReferences({ scalevOrderPk: "pk-1", pgReferenceId: "pg-1", scalevOrderId: "ord-1" })
    ).resolves.toMatchObject({ id: "by-pg" });
  });

  test("returns null without querying when no reference is given", async () => {
    await expect(findOrderByScalevReferences({})).resolves.toBeNull();
    expect(orMock).not.toHaveBeenCalled();
  });

  test("returns null when nothing matches or the read fails", async () => {
    await expect(findOrderByScalevReferences({ scalevOrderPk: "pk-1" })).resolves.toBeNull();

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    limitMock.mockResolvedValue({ data: null, error: { message: "boom" } });
    await expect(findOrderByScalevReferences({ scalevOrderPk: "pk-1" })).resolves.toBeNull();
    errorSpy.mockRestore();
  });
});

describe("getOrderItemsByOrderId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    eqMock.mockReturnValue({ order: orderMock });
  });

  test("throws instead of reporting a legacy order when the read fails", async () => {
    orderMock
      .mockReturnValueOnce({ order: orderMock })
      .mockResolvedValueOnce({ data: null, error: { message: "boom" } });

    await expect(getOrderItemsByOrderId("order-1")).rejects.toThrow("Failed to fetch order items");
  });
});
