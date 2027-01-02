import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type {
  OrderItemWithService,
  OrderWithService,
} from "@/lib/database.types";

const {
  claimVoucherDeliveriesMock,
  issueOrderVouchersMock,
  markVoucherDeliveryFailedMock,
  markVoucherDeliveryHandoffRequiredMock,
  markVoucherDeliverySentMock,
  sendVoucherEmailMock,
  sendVoucherWhatsAppMock,
  getOrderItemsByOrderIdMock,
  listVoucherDeliveryChannelsMock,
} = vi.hoisted(() => ({
  claimVoucherDeliveriesMock: vi.fn(),
  issueOrderVouchersMock: vi.fn(),
  markVoucherDeliveryFailedMock: vi.fn(),
  markVoucherDeliveryHandoffRequiredMock: vi.fn(),
  markVoucherDeliverySentMock: vi.fn(),
  sendVoucherEmailMock: vi.fn(),
  sendVoucherWhatsAppMock: vi.fn(),
  getOrderItemsByOrderIdMock: vi.fn(),
  listVoucherDeliveryChannelsMock: vi.fn(),
}));

vi.mock("@/lib/payment/voucher-writes", () => ({
  issueOrderVouchers: issueOrderVouchersMock,
}));

vi.mock("@/lib/payment/order-reads", () => ({
  getOrderItemsByOrderId: getOrderItemsByOrderIdMock,
}));

vi.mock("@/lib/payment/voucherDeliveryOutbox", () => ({
  claimVoucherDeliveries: claimVoucherDeliveriesMock,
  listVoucherDeliveryChannels: listVoucherDeliveryChannelsMock,
  markVoucherDeliveryFailed: markVoucherDeliveryFailedMock,
  markVoucherDeliveryHandoffRequired: markVoucherDeliveryHandoffRequiredMock,
  markVoucherDeliverySent: markVoucherDeliverySentMock,
}));

vi.mock("@/lib/payment/public-voucher-delivery", () => ({
  sendVoucherEmail: sendVoucherEmailMock,
  sendVoucherWhatsApp: sendVoucherWhatsAppMock,
}));

const order = {
  id: "order-1",
  customer_email: "buyer@example.com",
  customer_phone: "6281234567890",
  customer_name: "Faiz",
  total_amount: 450000,
  payment_order_id: "KSP-123",
  public_access_token: "public-token",
  created_at: "2026-11-28T03:00:00.000Z",
} as unknown as OrderWithService;

const item = {
  id: "item-1",
  order_id: "order-1",
  service_id: "service-1",
  recipient_name: "Penerima",
  recipient_email: "recipient@example.com",
  recipient_phone: "628111111111",
  sender_message: "Selamat menikmati",
  delivery_method: "BOTH",
  send_to: "RECIPIENT",
} as unknown as OrderItemWithService;

const voucher = {
  id: "voucher-1",
  code: "KSPV-001",
  source_order_item_id: "item-1",
  recipient_email: null,
  voided_at: null,
};

describe("createVoucherOnPaymentSuccess", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    issueOrderVouchersMock.mockResolvedValue([voucher]);
    claimVoucherDeliveriesMock.mockResolvedValue([
      { id: "delivery-whatsapp", channel: "WHATSAPP", claimToken: "claim-1" },
    ]);
    markVoucherDeliveryFailedMock.mockResolvedValue(undefined);
    markVoucherDeliveryHandoffRequiredMock.mockResolvedValue(undefined);
    markVoucherDeliverySentMock.mockResolvedValue(undefined);
    sendVoucherEmailMock.mockResolvedValue(undefined);
    sendVoucherWhatsAppMock.mockResolvedValue(
      "https://wa.me/628123456789?text=Voucher"
    );
    getOrderItemsByOrderIdMock.mockResolvedValue([
      { ...item, send_to: "PURCHASER", delivery_method: "WHATSAPP" },
    ]);
  });

  test("delivers the vouchers the database issued", async () => {
    const { createVoucherOnPaymentSuccess } = await import(
      "@/lib/payment/voucher-service"
    );

    const result = await createVoucherOnPaymentSuccess(order);

    expect(result).toEqual({
      success: true,
      voucherId: "voucher-1",
      voucherCode: "KSPV-001",
      voucherCount: 1,
    });
    expect(issueOrderVouchersMock).toHaveBeenCalledWith("order-1");
    expect(claimVoucherDeliveriesMock).toHaveBeenCalledWith({
      voucherId: "voucher-1",
      channels: ["WHATSAPP"],
    });
    expect(sendVoucherWhatsAppMock).toHaveBeenCalledWith(
      "KSP-123",
      "public-token",
      "item-1"
    );
    expect(markVoucherDeliveryHandoffRequiredMock).toHaveBeenCalledWith(
      "delivery-whatsapp",
      "claim-1",
      "https://wa.me/628123456789?text=Voucher"
    );
    expect(markVoucherDeliverySentMock).not.toHaveBeenCalled();
  });

  test("concurrent duplicate fulfillment calls send one claimed channel once", async () => {
    const { createVoucherOnPaymentSuccess } = await import(
      "@/lib/payment/voucher-service"
    );
    claimVoucherDeliveriesMock
      .mockResolvedValueOnce([
        { id: "delivery-1", channel: "WHATSAPP", claimToken: "claim-1" },
      ])
      .mockResolvedValueOnce([]);

    const results = await Promise.all([
      createVoucherOnPaymentSuccess(order),
      createVoucherOnPaymentSuccess(order),
    ]);

    expect(results.every((result) => result.success)).toBe(true);
    expect(claimVoucherDeliveriesMock).toHaveBeenCalledTimes(2);
    expect(sendVoucherWhatsAppMock).toHaveBeenCalledTimes(1);
    expect(markVoucherDeliveryHandoffRequiredMock).toHaveBeenCalledTimes(1);
    expect(markVoucherDeliverySentMock).not.toHaveBeenCalled();
  });

  test("claims and persists both item delivery channels", async () => {
    const { createVoucherOnPaymentSuccess } = await import(
      "@/lib/payment/voucher-service"
    );
    getOrderItemsByOrderIdMock.mockResolvedValue([item]);
    claimVoucherDeliveriesMock.mockResolvedValue([
      { id: "delivery-email", channel: "EMAIL", claimToken: "claim-email" },
      {
        id: "delivery-whatsapp",
        channel: "WHATSAPP",
        claimToken: "claim-whatsapp",
      },
    ]);

    const result = await createVoucherOnPaymentSuccess(order);

    expect(result.success).toBe(true);
    expect(claimVoucherDeliveriesMock).toHaveBeenCalledWith({
      voucherId: "voucher-1",
      channels: ["EMAIL", "WHATSAPP"],
    });
    expect(sendVoucherEmailMock).toHaveBeenCalledWith(
      "KSP-123",
      "public-token",
      "item-1"
    );
    expect(sendVoucherWhatsAppMock).toHaveBeenCalledWith(
      "KSP-123",
      "public-token",
      "item-1"
    );
    expect(markVoucherDeliverySentMock).toHaveBeenCalledWith(
      "delivery-email",
      "claim-email"
    );
    expect(markVoucherDeliveryHandoffRequiredMock).toHaveBeenCalledWith(
      "delivery-whatsapp",
      "claim-whatsapp",
      "https://wa.me/628123456789?text=Voucher"
    );
  });

  test("does not send when its delivery is already claimed or sent", async () => {
    const { createVoucherOnPaymentSuccess } = await import(
      "@/lib/payment/voucher-service"
    );
    getOrderItemsByOrderIdMock.mockResolvedValue([item]);
    claimVoucherDeliveriesMock.mockResolvedValue([]);

    const result = await createVoucherOnPaymentSuccess(order);

    expect(result).toEqual({
      success: true,
      voucherId: "voucher-1",
      voucherCode: "KSPV-001",
      voucherCount: 1,
    });
    expect(sendVoucherEmailMock).not.toHaveBeenCalled();
    expect(sendVoucherWhatsAppMock).not.toHaveBeenCalled();
  });

  test("delivers a WhatsApp-only gift that has no recipient email", async () => {
    const { createVoucherOnPaymentSuccess } = await import(
      "@/lib/payment/voucher-service"
    );
    getOrderItemsByOrderIdMock.mockResolvedValue([
      { ...item, recipient_email: null, delivery_method: "WHATSAPP" },
    ]);

    const result = await createVoucherOnPaymentSuccess(order);

    expect(result.success).toBe(true);
    expect(claimVoucherDeliveriesMock).toHaveBeenCalledWith({
      voucherId: "voucher-1",
      channels: ["WHATSAPP"],
    });
    expect(sendVoucherWhatsAppMock).toHaveBeenCalledWith("KSP-123", "public-token", "item-1");
  });

  test("skips voided vouchers and delivers the rest", async () => {
    const { createVoucherOnPaymentSuccess } = await import(
      "@/lib/payment/voucher-service"
    );
    getOrderItemsByOrderIdMock.mockResolvedValue([item, { ...item, id: "item-2" }]);
    issueOrderVouchersMock.mockResolvedValue([
      { ...voucher, voided_at: "2026-12-01T00:00:00.000Z" },
      { ...voucher, id: "voucher-2", source_order_item_id: "item-2" },
    ]);

    const result = await createVoucherOnPaymentSuccess(order);

    expect(result.success).toBe(true);
    expect(claimVoucherDeliveriesMock).toHaveBeenCalledOnce();
    expect(claimVoucherDeliveriesMock).toHaveBeenCalledWith(
      expect.objectContaining({ voucherId: "voucher-2" })
    );
    expect(sendVoucherWhatsAppMock).toHaveBeenCalledWith("KSP-123", "public-token", "item-2");
  });

  test("fails without delivering when issuance fails or returns nothing", async () => {
    const { createVoucherOnPaymentSuccess } = await import(
      "@/lib/payment/voucher-service"
    );
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    issueOrderVouchersMock.mockRejectedValueOnce(new Error("Failed to create voucher in database"));
    await expect(createVoucherOnPaymentSuccess(order)).resolves.toEqual({
      success: false,
      error: "Failed to create voucher in database",
    });

    issueOrderVouchersMock.mockResolvedValueOnce([]);
    await expect(createVoucherOnPaymentSuccess(order)).resolves.toMatchObject({ success: false });
    expect(claimVoucherDeliveriesMock).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  test("marks a claimed delivery failed before surfacing the send failure", async () => {
    const { createVoucherOnPaymentSuccess } = await import(
      "@/lib/payment/voucher-service"
    );
    const sendError = new Error("provider unavailable");
    sendVoucherWhatsAppMock.mockRejectedValue(sendError);

    const result = await createVoucherOnPaymentSuccess(order);

    expect(markVoucherDeliveryFailedMock).toHaveBeenCalledWith(
      "delivery-whatsapp",
      "claim-1",
      sendError
    );
    expect(markVoucherDeliverySentMock).not.toHaveBeenCalled();
    expect(markVoucherDeliveryHandoffRequiredMock).not.toHaveBeenCalled();
    expect(result).toEqual({
      success: false,
      error: "provider unavailable",
    });
  });

  test("claims every configured channel and marks each failed when public credentials are missing", async () => {
    const { createVoucherOnPaymentSuccess } = await import(
      "@/lib/payment/voucher-service"
    );
    getOrderItemsByOrderIdMock.mockResolvedValue([item]);
    claimVoucherDeliveriesMock.mockResolvedValue([
      { id: "delivery-email", channel: "EMAIL", claimToken: "claim-email" },
      {
        id: "delivery-whatsapp",
        channel: "WHATSAPP",
        claimToken: "claim-whatsapp",
      },
    ]);

    const result = await createVoucherOnPaymentSuccess({
      ...order,
      payment_order_id: null,
      public_access_token: null,
    } as unknown as OrderWithService);

    expect(claimVoucherDeliveriesMock).toHaveBeenCalledWith({
      voucherId: "voucher-1",
      channels: ["EMAIL", "WHATSAPP"],
    });
    expect(markVoucherDeliveryFailedMock).toHaveBeenCalledTimes(2);
    expect(markVoucherDeliveryFailedMock).toHaveBeenCalledWith(
      "delivery-email",
      "claim-email",
      expect.objectContaining({
        message: "Missing public access credentials for voucher delivery",
      })
    );
    expect(markVoucherDeliveryFailedMock).toHaveBeenCalledWith(
      "delivery-whatsapp",
      "claim-whatsapp",
      expect.objectContaining({
        message: "Missing public access credentials for voucher delivery",
      })
    );
    expect(sendVoucherEmailMock).not.toHaveBeenCalled();
    expect(sendVoucherWhatsAppMock).not.toHaveBeenCalled();
    expect(markVoucherDeliverySentMock).not.toHaveBeenCalled();
    expect(markVoucherDeliveryHandoffRequiredMock).not.toHaveBeenCalled();
    expect(result).toEqual({
      success: false,
      error: "Missing public access credentials for voucher delivery",
    });
  });

  test("does not require delivery credentials when no channel is claimable", async () => {
    const { createVoucherOnPaymentSuccess } = await import(
      "@/lib/payment/voucher-service"
    );
    getOrderItemsByOrderIdMock.mockResolvedValue([item]);
    claimVoucherDeliveriesMock.mockResolvedValue([]);

    const result = await createVoucherOnPaymentSuccess({
      ...order,
      payment_order_id: null,
      public_access_token: null,
    } as unknown as OrderWithService);

    expect(result.success).toBe(true);
    expect(markVoucherDeliveryFailedMock).not.toHaveBeenCalled();
    expect(sendVoucherEmailMock).not.toHaveBeenCalled();
    expect(sendVoucherWhatsAppMock).not.toHaveBeenCalled();
  });
});

describe("buyer copy of a gift voucher", () => {
  const giftVoucher = {
    id: "voucher-1",
    code: "KSPV-001",
    source_order_item_id: "item-1",
    recipient_email: "recipient@example.com",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    issueOrderVouchersMock.mockResolvedValue([giftVoucher]);
    getOrderItemsByOrderIdMock.mockResolvedValue([item]);
    listVoucherDeliveryChannelsMock.mockResolvedValue([]);
    markVoucherDeliverySentMock.mockResolvedValue(undefined);
    markVoucherDeliveryHandoffRequiredMock.mockResolvedValue(undefined);
    sendVoucherEmailMock.mockResolvedValue(undefined);
    sendVoucherWhatsAppMock.mockResolvedValue("https://wa.me/628111111111?text=Voucher");
  });

  test("a new gift delivery claims and sends the buyer copy", async () => {
    const { createVoucherOnPaymentSuccess } = await import("@/lib/payment/voucher-service");
    claimVoucherDeliveriesMock.mockResolvedValue([
      { id: "delivery-email", channel: "EMAIL", claimToken: "claim-email" },
      { id: "delivery-copy", channel: "EMAIL_BUYER_COPY", claimToken: "claim-copy" },
    ]);

    const result = await createVoucherOnPaymentSuccess(order);

    expect(result.success).toBe(true);
    expect(claimVoucherDeliveriesMock).toHaveBeenCalledWith(
      expect.objectContaining({ channels: ["EMAIL", "WHATSAPP", "EMAIL_BUYER_COPY"] })
    );
    expect(sendVoucherEmailMock).toHaveBeenCalledWith("KSP-123", "public-token", "item-1");
    expect(sendVoucherEmailMock).toHaveBeenCalledWith("KSP-123", "public-token", "item-1", "buyer");
    expect(markVoucherDeliverySentMock).toHaveBeenCalledWith("delivery-copy", "claim-copy");
  });

  test("no copy when the recipient email is the buyer's", async () => {
    const { createVoucherOnPaymentSuccess } = await import("@/lib/payment/voucher-service");
    issueOrderVouchersMock.mockResolvedValue([{
      ...giftVoucher,
      recipient_email: "Buyer@Example.com",
    }]);
    claimVoucherDeliveriesMock.mockResolvedValue([]);

    await createVoucherOnPaymentSuccess(order);

    expect(claimVoucherDeliveriesMock).toHaveBeenCalledWith(
      expect.objectContaining({ channels: ["EMAIL", "WHATSAPP"] })
    );
    expect(listVoucherDeliveryChannelsMock).not.toHaveBeenCalled();
  });

  test("a replayed webhook for an order emailed before this change sends no copy", async () => {
    const { createVoucherOnPaymentSuccess } = await import("@/lib/payment/voucher-service");
    listVoucherDeliveryChannelsMock.mockResolvedValue(["EMAIL", "WHATSAPP"]);
    claimVoucherDeliveriesMock.mockResolvedValue([]);

    await createVoucherOnPaymentSuccess(order);

    expect(claimVoucherDeliveriesMock).toHaveBeenCalledWith(
      expect.objectContaining({ channels: ["EMAIL", "WHATSAPP"] })
    );
    expect(sendVoucherEmailMock).not.toHaveBeenCalled();
  });

  let consoleErrorSpy: ReturnType<typeof vi.spyOn> | null = null;

  afterEach(() => {
    consoleErrorSpy?.mockRestore();
    consoleErrorSpy = null;
  });

  test("a failing copy is recorded for retry and does not fail the recipient delivery", async () => {
    const { createVoucherOnPaymentSuccess } = await import("@/lib/payment/voucher-service");
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    claimVoucherDeliveriesMock.mockResolvedValue([
      { id: "delivery-email", channel: "EMAIL", claimToken: "claim-email" },
      { id: "delivery-copy", channel: "EMAIL_BUYER_COPY", claimToken: "claim-copy" },
    ]);
    const copyError = new Error("Resend down for the copy");
    sendVoucherEmailMock.mockImplementation(async (...args: unknown[]) => {
      if (args[3] === "buyer") throw copyError;
    });
    markVoucherDeliveryFailedMock.mockResolvedValue(undefined);

    const result = await createVoucherOnPaymentSuccess(order);

    expect(result.success).toBe(true);
    expect(markVoucherDeliverySentMock).toHaveBeenCalledWith("delivery-email", "claim-email");
    expect(markVoucherDeliveryFailedMock).toHaveBeenCalledWith("delivery-copy", "claim-copy", copyError);
    expect(markVoucherDeliverySentMock).not.toHaveBeenCalledWith("delivery-copy", "claim-copy");
  });

  test("a failed channel lookup skips the copy and still delivers to the recipient", async () => {
    const { createVoucherOnPaymentSuccess } = await import("@/lib/payment/voucher-service");
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    listVoucherDeliveryChannelsMock.mockRejectedValue(new Error("outbox read failed"));
    claimVoucherDeliveriesMock.mockResolvedValue([
      { id: "delivery-email", channel: "EMAIL", claimToken: "claim-email" },
    ]);

    const result = await createVoucherOnPaymentSuccess(order);

    expect(result.success).toBe(true);
    expect(claimVoucherDeliveriesMock).toHaveBeenCalledWith(
      expect.objectContaining({ channels: ["EMAIL", "WHATSAPP"] })
    );
    expect(sendVoucherEmailMock).toHaveBeenCalledWith("KSP-123", "public-token", "item-1");
  });

  test("a failed copy with its own row is retried", async () => {
    const { createVoucherOnPaymentSuccess } = await import("@/lib/payment/voucher-service");
    listVoucherDeliveryChannelsMock.mockResolvedValue(["EMAIL", "WHATSAPP", "EMAIL_BUYER_COPY"]);
    claimVoucherDeliveriesMock.mockResolvedValue([
      { id: "delivery-copy", channel: "EMAIL_BUYER_COPY", claimToken: "claim-copy" },
    ]);

    await createVoucherOnPaymentSuccess(order);

    expect(claimVoucherDeliveriesMock).toHaveBeenCalledWith(
      expect.objectContaining({ channels: ["EMAIL", "WHATSAPP", "EMAIL_BUYER_COPY"] })
    );
    expect(sendVoucherEmailMock).toHaveBeenCalledTimes(1);
    expect(sendVoucherEmailMock).toHaveBeenCalledWith("KSP-123", "public-token", "item-1", "buyer");
  });

  test("an order placed before the buyer copy cutoff gets no copy", async () => {
    const { createVoucherOnPaymentSuccess, BUYER_COPY_CUTOFF } = await import("@/lib/payment/voucher-service");
    claimVoucherDeliveriesMock.mockResolvedValue([]);
    const justBefore = new Date(Date.parse(BUYER_COPY_CUTOFF) - 1000).toISOString();

    for (const created_at of ["2026-11-01T02:00:00.000Z", justBefore, null, "not a date"]) {
      claimVoucherDeliveriesMock.mockClear();
      await createVoucherOnPaymentSuccess({ ...order, created_at } as unknown as OrderWithService);
      expect(claimVoucherDeliveriesMock).toHaveBeenCalledWith(
        expect.objectContaining({ channels: ["EMAIL", "WHATSAPP"] })
      );
    }
    expect(listVoucherDeliveryChannelsMock).not.toHaveBeenCalled();
    expect(sendVoucherEmailMock).not.toHaveBeenCalledWith("KSP-123", "public-token", "item-1", "buyer");
  });

  test("an order placed at the cutoff gets the copy", async () => {
    const { createVoucherOnPaymentSuccess, BUYER_COPY_CUTOFF } = await import("@/lib/payment/voucher-service");
    claimVoucherDeliveriesMock.mockResolvedValue([]);

    await createVoucherOnPaymentSuccess({ ...order, created_at: BUYER_COPY_CUTOFF } as unknown as OrderWithService);

    expect(claimVoucherDeliveriesMock).toHaveBeenCalledWith(
      expect.objectContaining({ channels: ["EMAIL", "WHATSAPP", "EMAIL_BUYER_COPY"] })
    );
  });

  test("a voucher for the buyer gets no copy", async () => {
    const { createVoucherOnPaymentSuccess } = await import("@/lib/payment/voucher-service");
    getOrderItemsByOrderIdMock.mockResolvedValue([{ ...item, send_to: "PURCHASER" }]);
    claimVoucherDeliveriesMock.mockResolvedValue([]);

    await createVoucherOnPaymentSuccess(order);

    expect(claimVoucherDeliveriesMock).toHaveBeenCalledWith(
      expect.objectContaining({ channels: ["EMAIL", "WHATSAPP"] })
    );
    expect(listVoucherDeliveryChannelsMock).not.toHaveBeenCalled();
  });
});
