import { describe, expect, test } from "vitest";
import {
  voucherFaceValue,
  voucherFaceValueFromOrder,
} from "@/lib/payment/voucher-face-value";

describe("voucherFaceValue", () => {
  test("keeps the service price when a code removes the full line price", () => {
    expect(
      voucherFaceValue({ original_unit_price: 280000, unit_price: 0 })
    ).toBe(280000);
  });

  test("keeps the service list price for a partial discount", () => {
    expect(
      voucherFaceValue({ original_unit_price: 200000, unit_price: 10000 })
    ).toBe(200000);
  });

  test("falls back to the paid line price when no list price was stored", () => {
    expect(voucherFaceValue({ unit_price: 405000 })).toBe(405000);
    expect(voucherFaceValue({ original_unit_price: 0, unit_price: 405000 })).toBe(
      405000
    );
  });
});

describe("voucherFaceValueFromOrder", () => {
  test("uses the order subtotal as the service list price", () => {
    expect(
      voucherFaceValueFromOrder({ subtotal_amount: 200000, total_amount: 10000 })
    ).toBe(200000);
  });

  test("falls back to the paid total when subtotal is missing", () => {
    expect(voucherFaceValueFromOrder({ total_amount: 450000 })).toBe(450000);
  });
});
