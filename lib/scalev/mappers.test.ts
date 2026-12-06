import { describe, expect, test } from "vitest";
import { extractPaymentInstructionsFromIntent } from "@/lib/scalev/mappers";

const EMV = "00020101021226670016COM.NOBUBANK.WWW";

describe("extractPaymentInstructionsFromIntent", () => {
  test("reads flat DurianPay QR fields from the payment intent", () => {
    expect(
      extractPaymentInstructionsFromIntent({
        qr_string: EMV,
        expired_at: "2026-12-06T10:00:00Z",
        payment_gateway: "durianpay",
        amount: 150000,
      })
    ).toEqual({
      kind: "qris",
      qrString: EMV,
      amount: 150000,
      expiresAt: "2026-12-06T10:00:00Z",
      channelCode: "durianpay",
    });
  });

  test("reads QR fields nested under pg_payment_info", () => {
    expect(
      extractPaymentInstructionsFromIntent({
        pg_payment_info: { qr_string: EMV, expired_at: "2026-12-06T10:00:00Z" },
      })
    ).toMatchObject({ kind: "qris", qrString: EMV });
  });

  test("falls back to a QR image URL when there is no EMV payload", () => {
    expect(
      extractPaymentInstructionsFromIntent({
        qr_image_url: "https://cdn.example.com/qr.png",
      })
    ).toMatchObject({
      kind: "qris",
      qrImageUrl: "https://cdn.example.com/qr.png",
    });
  });

  test("drops a non-numeric amount instead of passing junk to the page", () => {
    expect(
      extractPaymentInstructionsFromIntent({ qr_string: EMV, amount: "x" })
    ).toMatchObject({ amount: null });
  });

  test("returns undefined when the intent carries no QR data", () => {
    expect(extractPaymentInstructionsFromIntent(null)).toBeUndefined();
    expect(
      extractPaymentInstructionsFromIntent({
        payment_url: "https://app.scalev.id/order/public/x",
      })
    ).toBeUndefined();
  });
});
