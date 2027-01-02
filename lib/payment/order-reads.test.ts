import { beforeEach, describe, expect, test, vi } from "vitest";

const { fromMock, selectMock, orMock, limitMock, eqMock, orderMock } = vi.hoisted(() => ({
  fromMock: vi.fn(),
  selectMock: vi.fn(),
  orMock: vi.fn(),
  limitMock: vi.fn(),
  eqMock: vi.fn(),
  orderMock: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  getAdminClient: () => ({
    from: (table: string) => {
      fromMock(table);
      return {
        select: (columns: string) => {
          selectMock(columns);
          return { eq: eqMock };
        },
      };
    },
  }),
}));

import { findOrderByScalevReferences, getOrderItemsByOrderId } from "@/lib/payment/order-reads";
import { ORDER_ITEM_SELECT, ORDER_SELECT } from "@/lib/payment/order-shape";

describe("findOrderByScalevReferences", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    eqMock.mockReturnValue({ or: orMock });
    orMock.mockReturnValue({ limit: limitMock });
    limitMock.mockResolvedValue({ data: [], error: null });
  });

  test("looks up every reference in one quoted or() query on order_payments", async () => {
    await findOrderByScalevReferences({
      scalevOrderPk: "pk-1",
      pgReferenceId: 'pg,"1"',
      scalevOrderId: "ord-1",
    });

    expect(fromMock).toHaveBeenCalledWith("order_payments");
    expect(selectMock.mock.calls[0][0]).toContain(`order:orders(${ORDER_SELECT})`);
    expect(eqMock).toHaveBeenCalledWith("provider", "scalev");
    expect(orMock).toHaveBeenCalledTimes(1);
    expect(orMock).toHaveBeenCalledWith(
      'provider_order_id.eq."pk-1",provider_transaction_id.eq."pg,\\"1\\"",provider_order_number.eq."ord-1"'
    );
  });

  test("prefers the Scalev order pk, then the pg reference, then the order id", async () => {
    limitMock.mockResolvedValue({
      data: [
        { provider_order_number: "ord-1", order: { id: "by-order-id" } },
        {
          provider_transaction_id: "pg-1",
          order: { id: "by-pg", payment: { provider: "scalev", provider_transaction_id: "pg-1" } },
        },
      ],
      error: null,
    });

    await expect(
      findOrderByScalevReferences({ scalevOrderPk: "pk-1", pgReferenceId: "pg-1", scalevOrderId: "ord-1" })
    ).resolves.toMatchObject({ id: "by-pg", scalev_pg_reference_id: "pg-1" });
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

  test("shapes items with their voucher and the name they were sold under", async () => {
    orderMock.mockReturnValueOnce({ order: orderMock }).mockResolvedValueOnce({
      data: [
        {
          id: "item-1",
          service_name: "Nama Lama",
          service_duration: 90,
          final_unit_price: 100,
          services: { name: "Nama Baru", duration: 60 },
          vouchers: [{ id: "voucher-1" }],
        },
      ],
      error: null,
    });

    const [item] = await getOrderItemsByOrderId("order-1");
    expect(selectMock).toHaveBeenCalledWith(ORDER_ITEM_SELECT);
    expect(item).toMatchObject({
      voucher_id: "voucher-1",
      vouchers: { id: "voucher-1" },
      services: { name: "Nama Lama", duration: 90 },
    });
  });

  test("throws instead of reporting no items when the read fails", async () => {
    orderMock
      .mockReturnValueOnce({ order: orderMock })
      .mockResolvedValueOnce({ data: null, error: { message: "boom" } });

    await expect(getOrderItemsByOrderId("order-1")).rejects.toThrow("Failed to fetch order items");
  });
});
