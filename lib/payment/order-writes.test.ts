import { beforeEach, describe, expect, test, vi } from "vitest";
import { DeliveryMethod, SendTo } from "@/lib/types";

const { rpcMock, transitionMock } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  transitionMock: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  getAdminClient: () => ({ rpc: rpcMock }),
}));
vi.mock("@/lib/payment/payment-state", () => ({
  transitionOrderPaymentState: transitionMock,
}));

import { createCheckoutOrder, markOrderFailedFromGateway } from "@/lib/payment/order-writes";

const order = {
  customer_name: "Sari",
  customer_email: "sari@example.com",
  customer_phone: "6281234567890",
  payment_method: "qris" as const,
  store_id: "store-1",
  subtotal_amount: 450000,
};
const item = {
  service_id: "service-1",
  recipient_name: "Sari",
  delivery_method: DeliveryMethod.EMAIL,
  send_to: SendTo.PURCHASER,
};

describe("createCheckoutOrder", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  test("creates the order and its items in one RPC call without item prices", async () => {
    rpcMock.mockResolvedValue({
      data: { status: "ok", order_id: "order-1", payment_order_id: "KSP-1" },
      error: null,
    });

    await expect(
      createCheckoutOrder(order, [{ ...item, final_unit_price: 1, voucher_id: "x" } as never])
    ).resolves.toEqual({ status: "ok", order: { id: "order-1", payment_order_id: "KSP-1" } });

    expect(rpcMock).toHaveBeenCalledOnce();
    expect(rpcMock).toHaveBeenCalledWith("create_checkout_order", {
      p_order: {
        ...order,
        public_access_token: expect.stringMatching(/^[A-Za-z0-9_-]{32}$/),
        sub_payment_method: null,
        discount_code_id: null,
        discount_amount: 0,
      },
      p_items: [{ ...item, recipient_email: null, recipient_phone: null, sender_message: null }],
    });
  });

  test.each([
    [{ status: "price_changed", subtotal_amount: 1 }, { status: "price_changed" }],
    [{ status: "service_unavailable" }, { status: "service_unavailable" }],
    [{ status: "invalid", reason: "invalid_customer_phone" }, { status: "invalid" }],
    [
      { status: "discount_rejected", reason: "EXPIRED", message: "Kedaluwarsa." },
      { status: "discount_rejected", reason: "EXPIRED", message: "Kedaluwarsa." },
    ],
    [
      { status: "discount_rejected" },
      { status: "discount_rejected", reason: "INVALID", message: "Kode diskon belum bisa dipakai." },
    ],
    [{ status: "ok" }, { status: "error" }],
    [null, { status: "error" }],
  ])("maps %j", async (data, expected) => {
    rpcMock.mockResolvedValue({ data, error: null });
    await expect(createCheckoutOrder(order, [item])).resolves.toEqual(expected);
  });

  test("reports a database error", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    await expect(createCheckoutOrder(order, [item])).resolves.toEqual({ status: "error" });
  });
});

describe("markOrderFailedFromGateway", () => {
  test("fails the order through the payment transition", async () => {
    transitionMock.mockResolvedValue({ accepted: true });
    await expect(markOrderFailedFromGateway("order-1")).resolves.toBe(true);
    expect(transitionMock).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: "order-1", targetStatus: "FAILED" })
    );
  });
});
