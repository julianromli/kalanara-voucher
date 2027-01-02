import {
  buildPaymentSnapshot,
  buildPublicOrderStatusWithItems,
  normalizeScalevStatus,
} from "@/lib/scalev/mappers";

describe("normalizeScalevStatus", () => {
  it("maps paid and settled states to COMPLETED", () => {
    expect(normalizeScalevStatus("paid", "confirmed")).toBe("COMPLETED");
    expect(normalizeScalevStatus("settled", "completed")).toBe("COMPLETED");
  });

  it("maps cancelled and expired states to FAILED", () => {
    expect(normalizeScalevStatus("expired", "pending")).toBe("FAILED");
    expect(normalizeScalevStatus("unpaid", "closed")).toBe("FAILED");
  });

  it("keeps conflict states as pending", () => {
    expect(normalizeScalevStatus("conflict", "confirmed")).toBe("PENDING");
  });

  it("maps refund states to REFUNDED", () => {
    expect(normalizeScalevStatus("refunded", "completed")).toBe("REFUNDED");
  });
});

describe("buildPaymentSnapshot", () => {
  it("prefers payment payload values and normalizes the result", () => {
    const snapshot = buildPaymentSnapshot(
      {
        id: "01a0a3c9-8c50-7bd7-9086-9a33c5bcc8e6",
        order_id: "ORD-1",
        payment_status: "paid",
        status: "completed",
        pg_reference_id: "PG-1",
        payment_method: "qris",
        sub_payment_method: null,
        invoice_url: "https://app.scalev.id/pay",
        paid_time: "2026-09-14T11:58:00.000Z",
      },
      null
    );

    expect(snapshot.orderPk).toBe("01a0a3c9-8c50-7bd7-9086-9a33c5bcc8e6");
    expect(snapshot.orderId).toBe("ORD-1");
    expect(snapshot.pgReferenceId).toBe("PG-1");
    expect(snapshot.paymentMethod).toBe("qris");
    expect(snapshot.normalizedStatus).toBe("COMPLETED");
    expect(snapshot.paymentLink).toBe("https://app.scalev.id/pay");
    expect(snapshot.providerEventAt).toBe("2026-09-14T11:58:00.000Z");
  });

  it("builds a hosted Scalev URL when only secret_slug is returned", () => {
    const snapshot = buildPaymentSnapshot(
      {
        id: "01a0a3c9-8c50-7bd7-9086-9a33c5bcc8e7",
        order_id: "ORD-2",
        payment_status: "pending",
        status: "created",
        secret_slug: "secret-token",
      },
      null
    );

    expect(snapshot.paymentLink).toBe(
      "https://app.scalev.id/order/public/secret-token"
    );
  });

  it("prefers an allowed direct payment_link over secret_slug", () => {
    const snapshot = buildPaymentSnapshot(
      {
        payment_status: "pending",
        payment_link: "https://app.scalev.id/pay/direct-checkout",
        secret_slug: "fallback-secret",
      },
      null
    );

    expect(snapshot.paymentLink).toBe(
      "https://app.scalev.id/pay/direct-checkout"
    );
  });

  it("rejects a Scalev payment_link outside checkout paths and uses secret_slug", () => {
    const snapshot = buildPaymentSnapshot(
      {
        payment_status: "pending",
        payment_link: "https://app.scalev.id/direct",
        secret_slug: "fallback-secret",
      },
      null
    );

    expect(snapshot.paymentLink).toBe(
      "https://app.scalev.id/order/public/fallback-secret"
    );
  });

  it("rejects external links and falls back to a safe secret slug", () => {
    const snapshot = buildPaymentSnapshot(
      {
        payment_status: "pending",
        invoice_url: "https://app.scalev.id.evil.test/invoice",
        payment_link: "https://example.com/direct",
        secret_slug: "fallback-secret",
      },
      null
    );

    expect(snapshot.paymentLink).toBe(
      "https://app.scalev.id/order/public/fallback-secret"
    );
  });

  it("rejects an absolute secret slug on a lookalike host", () => {
    const snapshot = buildPaymentSnapshot(
      {
        payment_status: "pending",
        secret_slug:
          "https://app.scalev.id.evil.test/order/public/stolen-secret",
      },
      null
    );

    expect(snapshot.paymentLink).toBeNull();
  });

  it("preserves safe historical non-Scalev payment links in public status", () => {
    const payload = buildPublicOrderStatusWithItems({
      id: "order-1",
      payment_status: "PENDING",
      payment_order_id: "KSP-1",
      order_items: [],
      payment_provider: "mayar",
      payment_link: "https://checkout.mayar.id/pay/historical-order",
    } as never);

    expect(payload.paymentLink).toBe(
      "https://checkout.mayar.id/pay/historical-order"
    );
  });

  it("rejects unsafe historical external payment links in public status", () => {
    const payload = buildPublicOrderStatusWithItems({
      id: "order-1",
      payment_status: "PENDING",
      payment_order_id: "KSP-1",
      order_items: [],
      payment_provider: "mayar",
      payment_link: "https://user:pass@checkout.mayar.id/pay/order",
    } as never);

    expect(payload.paymentLink).toBeNull();
  });

  it("extracts QRIS instructions from pg_payment_info when no hosted link is available", () => {
    const snapshot = buildPaymentSnapshot(
      {
        id: "01a0a3c9-8c50-7bd7-9086-9a33c5bcc8e8",
        order_id: "ORD-3",
        payment_status: "unpaid",
        status: "pending",
        pg_payment_info: {
          amount: 10000,
          payment_method: {
            qr_code: {
              amount: 10000,
              channel_code: "XENDIT",
              channel_properties: {
                expires_at: "2026-03-12T04:05:55.854402Z",
                qr_string: "00020101021226TESTQRSTRING6304ABCD",
              },
            },
          },
        },
      },
      null
    );

    expect(snapshot.paymentInstructions).toEqual({
      kind: "qris",
      amount: 10000,
      channelCode: "XENDIT",
      expiresAt: "2026-03-12T04:05:55.854402Z",
      qrString: "00020101021226TESTQRSTRING6304ABCD",
    });
  });

  it("extracts QRIS instructions from the flat DurianPay pg_payment_info shape", () => {
    const snapshot = buildPaymentSnapshot(
      {
        id: "01a2481f-5a40-7bb5-86c1-cf90b1ba8cad",
        order_id: "261206QSJPBZX",
        payment_status: "unpaid",
        status: "pending",
        payment_method: "qris",
        pg_payment_info: {
          payment_gateway: "durianpay",
          expired_at: "2026-12-05T22:02:25.970968784Z",
          qr_string: "00020101021226DURIANPAYQRIS6304ABCD",
          qr_image_url:
            "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        },
      },
      null
    );

    expect(snapshot.paymentInstructions).toEqual({
      kind: "qris",
      amount: null,
      channelCode: "durianpay",
      expiresAt: "2026-12-05T22:02:25.970968784Z",
      qrString: "00020101021226DURIANPAYQRIS6304ABCD",
    });
  });

  it("extracts virtual account instructions from the flat pg_payment_info shape", () => {
    const snapshot = buildPaymentSnapshot(
      {
        payment_status: "unpaid",
        status: "pending",
        payment_method: "va_bca",
        pg_payment_info: {
          payment_gateway: "durianpay",
          bank_code: "BCA",
          va_number: "8277012345678901",
          va_name: "Kalanara Spa",
          expired_at: "2026-12-07T02:00:00Z",
          qr_string: null,
          qr_image_url: null,
          amount: 450000,
        },
      },
      null
    );

    expect(snapshot.paymentInstructions).toEqual({
      kind: "va",
      vaNumber: "8277012345678901",
      bankCode: "BCA",
      vaName: "Kalanara Spa",
      amount: 450000,
      expiresAt: "2026-12-07T02:00:00Z",
    });
  });

  it("prefers the QR when a payload carries both a QR and a va_number key", () => {
    const snapshot = buildPaymentSnapshot(
      {
        payment_status: "unpaid",
        pg_payment_info: {
          qr_string: "00020101021226DURIANPAYQRIS6304ABCD",
          va_number: "",
        },
      },
      null
    );

    expect(snapshot.paymentInstructions).toMatchObject({ kind: "qris" });
  });

  it("has no instructions when a virtual account payload has no number yet", () => {
    const snapshot = buildPaymentSnapshot(
      {
        payment_status: "unpaid",
        pg_payment_info: { payment_gateway: "durianpay", va_number: null },
      },
      null
    );

    expect(snapshot.paymentInstructions).toBeUndefined();
  });

  it("falls back to a DurianPay QR image when no EMV payload is present", () => {
    const qrImageUrl = "https://pay.example.com/qris/order.png";
    const snapshot = buildPaymentSnapshot(
      {
        payment_status: "unpaid",
        status: "pending",
        pg_payment_info: {
          payment_gateway: "durianpay",
          expired_at: "2026-12-05T22:02:25.970968784Z",
          qr_image_url: qrImageUrl,
        },
      },
      null
    );

    expect(snapshot.paymentInstructions).toEqual({
      kind: "qris",
      amount: null,
      channelCode: "durianpay",
      expiresAt: "2026-12-05T22:02:25.970968784Z",
      qrImageUrl,
    });
  });

  it("treats a DurianPay-native data URL in qr_string as an image", () => {
    const qrImageUrl =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const snapshot = buildPaymentSnapshot(
      {
        payment_status: "unpaid",
        pg_payment_info: {
          payment_gateway: "durianpay",
          qr_string: qrImageUrl,
        },
      },
      null
    );

    expect(snapshot.paymentInstructions).toEqual({
      kind: "qris",
      amount: null,
      channelCode: "durianpay",
      expiresAt: null,
      qrImageUrl,
    });
  });

  it("ignores unsafe qr image URLs", () => {
    const snapshot = buildPaymentSnapshot(
      {
        payment_status: "unpaid",
        pg_payment_info: {
          qr_image_url: "javascript:alert(1)",
        },
      },
      null
    );

    expect(snapshot.paymentInstructions).toBeUndefined();
  });

  it("chooses the first non-empty valid Scalev event timestamp", () => {
    const snapshot = buildPaymentSnapshot(
      {
        payment_status: "paid",
        settled_time: "not-a-date",
        paid_time: "2026-09-14T11:58:00.000Z",
      },
      null
    );

    expect(snapshot.providerEventAt).toBe("2026-09-14T11:58:00.000Z");
  });
});

describe("buildPublicOrderStatusWithItems", () => {
  it("orders public items deterministically by sort_order then created_at", () => {
    const baseItem = {
      voucher_id: null,
      vouchers: null,
      original_unit_price: 100,
      final_unit_price: 100,
    };
    const payload = buildPublicOrderStatusWithItems({
      id: "order-1",
      payment_status: "PENDING",
      payment_order_id: "KSP-1",
      order_items: [
        { ...baseItem, id: "item-3", sort_order: 2, created_at: "2026-01-01T00:00:00Z", services: { name: "Tiga", duration: 60 } },
        { ...baseItem, id: "item-2", sort_order: 1, created_at: "2026-01-02T00:00:00Z", services: { name: "Dua", duration: 60 } },
        { ...baseItem, id: "item-1", sort_order: 1, created_at: "2026-01-01T00:00:00Z", services: { name: "Satu", duration: 60 } },
      ],
    } as never);

    expect(payload.orderDetails?.items.map((item) => item.serviceName)).toEqual([
      "Satu", "Dua", "Tiga",
    ]);
  });
});

describe("public order prices", () => {
  it("shows the paid price per item and the face value on the voucher", () => {
    const payload = buildPublicOrderStatusWithItems({
      id: "order-1",
      payment_status: "COMPLETED",
      payment_order_id: "KSP-1",
      order_items: [
        {
          id: "item-1",
          sort_order: 0,
          created_at: "2026-01-01T00:00:00Z",
          original_unit_price: 200000,
          final_unit_price: 180000,
          unit_price: 1,
          recipient_email: null,
          services: { name: "Satu", duration: 60 },
          vouchers: { code: "KSP-2026-ABCD1234", amount: 200000, expiry_date: "2026-04-01" },
        },
      ],
    } as never);

    expect(payload.status).toBe("completed");
    expect(payload.orderDetails.items[0]).toMatchObject({ originalPrice: 200000, price: 180000 });
    expect(payload.voucher).toMatchObject({ amount: 200000, recipientEmail: null });
  });
});
