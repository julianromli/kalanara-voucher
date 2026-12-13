import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const { getPublicOrderDetailsWithItemsMock, resendSendMock, generateVoucherPdfMock } = vi.hoisted(
  () => ({
    getPublicOrderDetailsWithItemsMock: vi.fn(),
    resendSendMock: vi.fn(),
    generateVoucherPdfMock: vi.fn(),
  })
);

vi.mock("@/lib/payment/order-capability-reads", () => ({
  getPublicOrderDetailsWithItems: getPublicOrderDetailsWithItemsMock,
}));

vi.mock("resend", () => ({
  Resend: class {
    emails = { send: resendSendMock };
  },
}));

vi.mock("@/lib/pdf", () => ({
  generateVoucherPDF: generateVoucherPdfMock,
}));

const voucherPdfBytes = Buffer.from("%PDF-1.3 voucher");

function pdfFile(contents: Buffer) {
  const bytes = Uint8Array.from(contents);
  return { arrayBuffer: async () => bytes.buffer };
}

interface ItemOrderOverrides {
  sendTo?: "RECIPIENT" | "PURCHASER";
  recipientEmail?: string;
  buyerEmail?: string | null;
  senderMessage?: string | null;
  expiryDate?: string;
  paymentStatus?: string;
}

function itemOrder(overrides: ItemOrderOverrides = {}) {
  return {
    id: "order-1",
    payment_order_id: "server-order-1",
    public_access_token: "server-token",
    payment_status: overrides.paymentStatus ?? "COMPLETED",
    customer_phone: "0812-3456-789",
    customer_email: overrides.buyerEmail === undefined ? "buyer@example.com" : overrides.buyerEmail,
    order_items: [
      {
        id: "item-1",
        send_to: overrides.sendTo ?? "RECIPIENT",
        recipient_phone: "+62 813 1111 2222",
        vouchers: {
          id: "voucher-1",
          code: "KSPV-001",
          recipient_email: overrides.recipientEmail ?? "recipient@example.com",
          recipient_name: "Penerima",
          sender_name: "Pengirim",
          sender_message: overrides.senderMessage ?? null,
          amount: 450000,
          expiry_date: overrides.expiryDate ?? "2027-01-01T00:00:00.000Z",
        },
        services: { name: "Balinese Massage", duration: 60 },
      },
    ],
  };
}

describe("authorized voucher delivery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://voucher.example.com/");
    vi.stubEnv("VOUCHER_PDF_LINK_SECRET", "test-link-secret");
    resendSendMock.mockResolvedValue({ data: { id: "email-1" }, error: null });
    generateVoucherPdfMock.mockResolvedValue(pdfFile(voucherPdfBytes));
  });
  afterEach(() => vi.unstubAllEnvs());

  test("returns the root voucher for a legacy order without order_items", async () => {
    getPublicOrderDetailsWithItemsMock.mockResolvedValue({
      id: "order-1",
      payment_order_id: "KSP-1",
      public_access_token: "token",
      payment_status: "COMPLETED",
      customer_phone: "62812",
      customer_email: "buyer@example.com",
      recipient_phone: "62813",
      send_to: "RECIPIENT",
      vouchers: {
        id: "voucher-1",
        code: "KSPV-1",
        recipient_email: "recipient@example.com",
        recipient_name: "Penerima",
        sender_name: "Pengirim",
        sender_message: null,
        amount: 450000,
        expiry_date: "2027-09-14",
        services: { name: "Spa", duration: 60 },
      },
      order_items: [],
    });
    const { getAuthorizedVoucherDelivery } = await import(
      "@/lib/payment/public-voucher-delivery"
    );

    await expect(
      getAuthorizedVoucherDelivery("KSP-1", "token")
    ).resolves.toEqual(
      {
        orderId: "KSP-1",
        token: "token",
        voucherCode: "KSPV-1",
        recipientEmail: "recipient@example.com",
        buyerEmail: "buyer@example.com",
        voucherId: "voucher-1",
        sendTo: "RECIPIENT",
        recipientPhone: "62813",
        recipientName: "Penerima",
        senderName: "Pengirim",
        senderMessage: null,
        serviceName: "Spa",
        serviceDuration: 60,
        amount: 450000,
        expiryDate: "2027-09-14",
      }
    );
  });

  test("projects an item voucher through the same delivery shape", async () => {
    getPublicOrderDetailsWithItemsMock.mockResolvedValue({
      id: "order-1",
      payment_order_id: "KSP-1",
      public_access_token: "token",
      payment_status: "COMPLETED",
      customer_phone: "62812",
      customer_email: "buyer@example.com",
      order_items: [
        {
          id: "item-1",
          send_to: "PURCHASER",
          recipient_phone: "62813",
          vouchers: {
            id: "voucher-1",
            code: "KSPV-2",
            recipient_email: "recipient@example.com",
            recipient_name: "Penerima",
            sender_name: "Pengirim",
            sender_message: "Selamat menikmati",
            amount: 550000,
            expiry_date: "2027-09-15",
          },
          services: { name: "Massage", duration: 90 },
        },
      ],
    });
    const { getAuthorizedVoucherDelivery } = await import(
      "@/lib/payment/public-voucher-delivery"
    );

    await expect(
      getAuthorizedVoucherDelivery("KSP-1", "token")
    ).resolves.toEqual(
      {
        orderId: "KSP-1",
        token: "token",
        voucherCode: "KSPV-2",
        recipientEmail: "recipient@example.com",
        buyerEmail: "buyer@example.com",
        voucherId: "voucher-1",
        sendTo: "PURCHASER",
        recipientPhone: "62812",
        recipientName: "Penerima",
        senderName: "Pengirim",
        senderMessage: "Selamat menikmati",
        serviceName: "Massage",
        serviceDuration: 90,
        amount: 550000,
        expiryDate: "2027-09-15",
      }
    );
  });

  test("returns null for an order that is not paid", async () => {
    getPublicOrderDetailsWithItemsMock.mockResolvedValue(itemOrder({ paymentStatus: "PENDING" }));
    const { getAuthorizedVoucherDelivery } = await import("@/lib/payment/public-voucher-delivery");

    await expect(getAuthorizedVoucherDelivery("server-order-1", "server-token")).resolves.toBeNull();
  });
});

describe("sendVoucherWhatsApp", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://voucher.example.com/");
  });
  afterEach(() => vi.unstubAllEnvs());

  test("returns a wa.me handoff link for the recipient with the verify link", async () => {
    getPublicOrderDetailsWithItemsMock.mockResolvedValue(itemOrder());
    const { sendVoucherWhatsApp } = await import("@/lib/payment/public-voucher-delivery");

    const url = new URL(await sendVoucherWhatsApp("server-order-1", "server-token", "item-1"));

    expect(getPublicOrderDetailsWithItemsMock).toHaveBeenCalledWith("server-order-1", "server-token");
    expect(url.origin).toBe("https://wa.me");
    expect(url.pathname).toBe("/6281311112222");
    const text = url.searchParams.get("text") ?? "";
    expect(text).toContain("KSPV-001");
    expect(text).toContain("https://voucher.example.com/verify?code=KSPV-001");
  });

  test("needs NEXT_PUBLIC_APP_URL instead of falling back to another host", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    getPublicOrderDetailsWithItemsMock.mockResolvedValue(itemOrder());
    const { sendVoucherWhatsApp } = await import("@/lib/payment/public-voucher-delivery");

    await expect(sendVoucherWhatsApp("server-order-1", "server-token")).rejects.toThrow(
      "NEXT_PUBLIC_APP_URL"
    );
  });

  test("rejects when the capability does not match a paid order", async () => {
    getPublicOrderDetailsWithItemsMock.mockResolvedValue(null);
    const { sendVoucherWhatsApp } = await import("@/lib/payment/public-voucher-delivery");

    await expect(sendVoucherWhatsApp("server-order-1", "wrong")).rejects.toThrow(
      /not available/
    );
  });
});

describe("sendVoucherEmail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://voucher.example.com/");
    vi.stubEnv("VOUCHER_PDF_LINK_SECRET", "test-link-secret");
    resendSendMock.mockResolvedValue({ data: { id: "email-1" }, error: null });
    generateVoucherPdfMock.mockResolvedValue(pdfFile(voucherPdfBytes));
    getPublicOrderDetailsWithItemsMock.mockResolvedValue(itemOrder());
  });
  afterEach(() => vi.unstubAllEnvs());

  async function send(audience?: "buyer") {
    const { sendVoucherEmail } = await import("@/lib/payment/public-voucher-delivery");
    return sendVoucherEmail("server-order-1", "server-token", "item-1", audience);
  }

  test("sends with a stable server-derived email idempotency key", async () => {
    await send();
    await send();

    expect(resendSendMock).toHaveBeenCalledTimes(2);
    const firstOptions = resendSendMock.mock.calls[0][1];
    expect(firstOptions).toEqual({
      idempotencyKey: expect.stringMatching(/^voucher-email-[a-f0-9]{64}$/),
    });
    expect(resendSendMock.mock.calls[1][1]).toEqual(firstOptions);
    expect(resendSendMock.mock.calls[0][0].to).toEqual(["recipient@example.com"]);
  });

  test("uses a new idempotency key when rendered voucher content changes", async () => {
    await send();
    getPublicOrderDetailsWithItemsMock.mockResolvedValueOnce(
      itemOrder({ senderMessage: "Pesan yang diperbarui", expiryDate: "2027-02-01T00:00:00.000Z" })
    );
    await send();

    const [first, second] = resendSendMock.mock.calls.map((call) => call[1].idempotencyKey);
    expect(second).not.toBe(first);
  });

  test("uses a new idempotency key when the download link changes", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await send();
    vi.stubEnv("VOUCHER_PDF_LINK_SECRET", "rotated-link-secret");
    await send();
    vi.stubEnv("VOUCHER_PDF_LINK_SECRET", "");
    await send();
    warn.mockRestore();

    const keys = resendSendMock.mock.calls.map((call) => call[1].idempotencyKey);
    expect(new Set(keys).size).toBe(3);
  });

  test("attaches the same voucher PDF that the buyer can download", async () => {
    await send();

    expect(generateVoucherPdfMock).toHaveBeenCalledWith({
      code: "KSPV-001",
      serviceName: "Balinese Massage",
      recipientName: "Penerima",
      senderName: "Pengirim",
      senderMessage: undefined,
      expiryDate: "2027-01-01T00:00:00.000Z",
    });
    const payload = resendSendMock.mock.calls[0][0];
    expect(payload.attachments).toEqual([
      {
        filename: "kalanara-voucher-KSPV-001.pdf",
        content: voucherPdfBytes.toString("base64"),
        contentType: "application/pdf",
      },
    ]);
  });

  test("links the download button to a signed PDF URL for this voucher", async () => {
    const { signVoucherPdfCode } = await import("@/lib/payment/voucher-pdf-link");
    await send();

    const payload = resendSendMock.mock.calls[0][0];
    expect(payload.html).toContain(
      `https://voucher.example.com/api/vouchers/pdf?code=KSPV-001&amp;sig=${signVoucherPdfCode("KSPV-001")}`
    );
    expect(payload.html).toContain("https://voucher.example.com/email/voucher-hero.jpg");
    expect(payload.html).not.toContain("server-token");
  });

  test("still sends the email without a download button when the link secret is missing", async () => {
    vi.stubEnv("VOUCHER_PDF_LINK_SECRET", "");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await send();

    const payload = resendSendMock.mock.calls[0][0];
    expect(payload.html).not.toContain("/api/vouchers/pdf");
    expect(payload.attachments).toHaveLength(1);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  test("does not send the email when the voucher PDF is invalid", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    generateVoucherPdfMock.mockResolvedValueOnce(pdfFile(Buffer.from("not-a-pdf")));

    await expect(send()).rejects.toThrow("Failed to generate voucher PDF");
    expect(resendSendMock).not.toHaveBeenCalled();
  });

  test("throws when the provider rejects the email", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    resendSendMock.mockResolvedValueOnce({
      data: null,
      error: { name: "validation_error", message: "Invalid to address" },
    });

    await expect(send()).rejects.toThrow(/Failed to send email/);
  });

  describe("buyer copy", () => {
    test("sends the buyer copy to the buyer with its own subject, note and key", async () => {
      await send();
      await send("buyer");

      const [giftPayload, giftOptions] = resendSendMock.mock.calls[0];
      const [copyPayload, copyOptions] = resendSendMock.mock.calls[1];
      expect(giftPayload.to).toEqual(["recipient@example.com"]);
      expect(copyPayload.to).toEqual(["buyer@example.com"]);
      expect(copyPayload.subject).toBe("Your copy: Kalanara Spa voucher for Penerima");
      expect(copyPayload.html).toContain("This is your copy.");
      expect(copyPayload.html).toContain("recipient@example.com");
      expect(giftPayload.html).not.toContain("This is your copy.");
      expect(copyPayload.attachments).toEqual(giftPayload.attachments);
      expect(copyOptions.idempotencyKey).toMatch(/^voucher-email-[a-f0-9]{64}$/);
      expect(copyOptions.idempotencyKey).not.toBe(giftOptions.idempotencyKey);
    });

    test("skips the copy when the recipient address is the buyer's", async () => {
      getPublicOrderDetailsWithItemsMock.mockResolvedValue(
        itemOrder({ recipientEmail: "Buyer@Example.com" })
      );

      await expect(send("buyer")).resolves.toBeUndefined();
      expect(resendSendMock).not.toHaveBeenCalled();
    });

    test("throws when the order has no buyer email", async () => {
      getPublicOrderDetailsWithItemsMock.mockResolvedValue(itemOrder({ buyerEmail: null }));

      await expect(send("buyer")).rejects.toThrow(/Buyer email/);
      expect(resendSendMock).not.toHaveBeenCalled();
    });

    test("refuses a copy for a voucher bought for the buyer", async () => {
      getPublicOrderDetailsWithItemsMock.mockResolvedValue(itemOrder({ sendTo: "PURCHASER" }));

      await expect(send("buyer")).rejects.toThrow(/bought for someone else/);
      expect(resendSendMock).not.toHaveBeenCalled();
    });
  });
});
