import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Order, OrderItem } from "@/lib/database.types";

const {
  revalidateTagMock,
  voucherLookupMock,
  voucherInsertMock,
  insertSingleMock,
  updateOrderItemVoucherIdMock,
  updateOrderVoucherIdMock,
  getVoucherDefaultExpirationDaysMock,
} = vi.hoisted(() => ({
  revalidateTagMock: vi.fn(),
  voucherLookupMock: vi.fn(),
  voucherInsertMock: vi.fn(),
  insertSingleMock: vi.fn(),
  updateOrderItemVoucherIdMock: vi.fn(),
  updateOrderVoucherIdMock: vi.fn(),
  getVoucherDefaultExpirationDaysMock: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidateTag: revalidateTagMock }));

vi.mock("@/lib/supabase/admin", () => ({
  getAdminClient: () => ({
    from: (table: string) => {
      if (table !== "vouchers") throw new Error(`unexpected table ${table}`);
      return {
        select: () => ({
          eq: (column: string, value: string) => ({
            maybeSingle: () => voucherLookupMock(column, value),
          }),
        }),
        insert: voucherInsertMock,
      };
    },
  }),
}));

vi.mock("@/lib/payment/order-writes", () => ({
  updateOrderItemVoucherId: updateOrderItemVoucherIdMock,
  updateOrderVoucherId: updateOrderVoucherIdMock,
}));

vi.mock("@/lib/payment/voucher-expiry-settings", () => ({
  getVoucherDefaultExpirationDays: getVoucherDefaultExpirationDaysMock,
}));

import {
  createVoucherExpiryLoader,
  createVoucherForPaidOrder,
  createVoucherForPaidOrderItem,
} from "@/lib/payment/voucher-writes";
import { DASHBOARD_STATS_CACHE_TAG } from "@/lib/cache-tags";

const order = {
  id: "order-1",
  payment_status: "COMPLETED",
  customer_name: "Faiz",
  customer_email: "buyer@example.com",
  voucher_id: null,
  service_id: "service-1",
  recipient_name: "Ayu",
  recipient_email: "ayu@example.com",
  send_to: "RECIPIENT",
  sender_message: null,
  total_amount: 405000,
} as unknown as Order;

function item(overrides: Partial<OrderItem> = {}): OrderItem {
  return {
    id: "item-1",
    order_id: "order-1",
    service_id: "service-1",
    recipient_name: "Ayu",
    recipient_email: "ayu@example.com",
    send_to: "RECIPIENT",
    sender_message: "Selamat menikmati",
    unit_price: 405000,
    voucher_id: null,
    ...overrides,
  } as OrderItem;
}

describe("voucher writes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getVoucherDefaultExpirationDaysMock.mockResolvedValue(90);
    voucherLookupMock.mockResolvedValue({ data: null, error: null });
    voucherInsertMock.mockReturnValue({ select: () => ({ single: insertSingleMock }) });
    insertSingleMock.mockResolvedValue({
      data: { id: "voucher-1", code: "KSP-2026-ABCDEFGH" },
      error: null,
    });
    updateOrderItemVoucherIdMock.mockResolvedValue(true);
    updateOrderVoucherIdMock.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test("issues an item voucher from the loaded order and item", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-15T08:00:00.000Z"));

    const voucher = await createVoucherForPaidOrderItem(order, item());

    expect(voucher).toEqual({ id: "voucher-1", code: "KSP-2026-ABCDEFGH" });
    expect(voucherLookupMock).toHaveBeenCalledWith("source_order_item_id", "item-1");
    expect(voucherInsertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        source_order_item_id: "item-1",
        service_id: "service-1",
        amount: 405000,
        is_redeemed: false,
        expiry_date: "2026-09-13T08:00:00.000Z",
        code: expect.stringMatching(/^KSP-\d{4}-[A-Z0-9]{8}$/),
      })
    );
    expect(updateOrderItemVoucherIdMock).toHaveBeenCalledWith("item-1", "voucher-1");
    expect(revalidateTagMock).toHaveBeenCalledWith(DASHBOARD_STATS_CACHE_TAG, "max");
  });

  test("stores the service list price when a paid item used a partial discount", async () => {
    await createVoucherForPaidOrderItem(
      order,
      item({ original_unit_price: 200000, unit_price: 10000 } as Partial<OrderItem>)
    );

    expect(voucherInsertMock).toHaveBeenCalledWith(
      expect.objectContaining({ source_order_item_id: "item-1", amount: 200000 })
    );
  });

  test("refuses an order that is not completed or an item of another order", async () => {
    await expect(
      createVoucherForPaidOrderItem({ ...order, payment_status: "PENDING" } as Order, item())
    ).rejects.toThrow("Order is not eligible");
    await expect(
      createVoucherForPaidOrderItem(order, item({ order_id: "order-2" }))
    ).rejects.toThrow("Order item is not eligible");
    await expect(
      createVoucherForPaidOrder({ ...order, payment_status: "REFUNDED" } as Order)
    ).rejects.toThrow("Order is not eligible");
    expect(voucherInsertMock).not.toHaveBeenCalled();
  });

  test("relinks a voucher already issued for the item instead of inserting", async () => {
    voucherLookupMock.mockResolvedValue({ data: { id: "voucher-existing" }, error: null });

    await expect(createVoucherForPaidOrderItem(order, item())).resolves.toEqual({
      id: "voucher-existing",
    });
    expect(voucherInsertMock).not.toHaveBeenCalled();
    expect(updateOrderItemVoucherIdMock).toHaveBeenCalledWith("item-1", "voucher-existing");
  });

  test("returns the linked voucher when the item already has one", async () => {
    voucherLookupMock.mockResolvedValue({ data: { id: "voucher-linked" }, error: null });

    await createVoucherForPaidOrderItem(order, item({ voucher_id: "voucher-linked" }));

    expect(voucherLookupMock).toHaveBeenCalledWith("id", "voucher-linked");
    expect(voucherInsertMock).not.toHaveBeenCalled();
  });

  test("retries with a new code when the code is already taken", async () => {
    insertSingleMock
      .mockResolvedValueOnce({
        data: null,
        error: {
          code: "23505",
          message: 'duplicate key value violates unique constraint "vouchers_code_key"',
          details: "Key (code)=(KSP-2026-AAAAAAAA) already exists.",
        },
      })
      .mockResolvedValueOnce({ data: { id: "voucher-2" }, error: null });

    await expect(createVoucherForPaidOrderItem(order, item())).resolves.toEqual({
      id: "voucher-2",
    });
    expect(voucherInsertMock).toHaveBeenCalledTimes(2);
    const codes = voucherInsertMock.mock.calls.map(([row]) => row.code);
    expect(codes[0]).not.toBe(codes[1]);
  });

  test("returns the concurrent writer's voucher on a source conflict", async () => {
    insertSingleMock.mockResolvedValueOnce({
      data: null,
      error: {
        code: "23505",
        message:
          'duplicate key value violates unique constraint "idx_vouchers_source_order_item_id_unique"',
        details: "Key (source_order_item_id)=(item-1) already exists.",
      },
    });
    voucherLookupMock
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { id: "voucher-concurrent" }, error: null });

    await expect(createVoucherForPaidOrderItem(order, item())).resolves.toEqual({
      id: "voucher-concurrent",
    });
    expect(voucherInsertMock).toHaveBeenCalledTimes(1);
    expect(voucherLookupMock).toHaveBeenLastCalledWith("source_order_item_id", "item-1");
  });

  test("gives up after repeated code collisions", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    insertSingleMock.mockResolvedValue({
      data: null,
      error: { code: "23505", message: "vouchers_code_key" },
    });

    await expect(createVoucherForPaidOrderItem(order, item())).resolves.toBeNull();
    expect(voucherInsertMock).toHaveBeenCalledTimes(5);
    consoleError.mockRestore();
  });

  test("reads the configured expiry once for every item of an order", async () => {
    getVoucherDefaultExpirationDaysMock.mockResolvedValue(45);
    const loadExpiryDate = createVoucherExpiryLoader(new Date("2026-06-15T08:00:00.000Z"));

    await Promise.all([
      createVoucherForPaidOrderItem(order, item(), loadExpiryDate),
      createVoucherForPaidOrderItem(order, item({ id: "item-2" }), loadExpiryDate),
    ]);

    expect(getVoucherDefaultExpirationDaysMock).toHaveBeenCalledOnce();
    for (const [row] of voucherInsertMock.mock.calls) {
      expect(row.expiry_date).toBe("2026-07-30T08:00:00.000Z");
    }
  });

  test("issues a legacy order voucher keyed on the order", async () => {
    await createVoucherForPaidOrder(order);

    expect(voucherLookupMock).toHaveBeenCalledWith("source_order_id", "order-1");
    expect(voucherInsertMock).toHaveBeenCalledWith(
      expect.objectContaining({ source_order_id: "order-1", source_order_item_id: null })
    );
    expect(updateOrderVoucherIdMock).toHaveBeenCalledWith("order-1", "voucher-1");
  });
});
