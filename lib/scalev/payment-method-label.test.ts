import { describe, expect, test } from "vitest";
import { paymentMethodLabel } from "@/lib/scalev/payment-method-label";

describe("paymentMethodLabel", () => {
  test("maps Scalev method codes to human labels", () => {
    expect(paymentMethodLabel("qris")).toBe("QRIS");
    expect(paymentMethodLabel("ovo")).toBe("OVO");
    expect(paymentMethodLabel("linkaja")).toBe("LinkAja");
  });

  test("treats method codes as case-insensitive", () => {
    expect(paymentMethodLabel("QRIS")).toBe("QRIS");
    expect(paymentMethodLabel("LinkAja")).toBe("LinkAja");
  });

  test("falls back to QRIS when the method is missing", () => {
    expect(paymentMethodLabel(undefined)).toBe("QRIS");
    expect(paymentMethodLabel("")).toBe("QRIS");
  });
});
