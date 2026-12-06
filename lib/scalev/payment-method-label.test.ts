import { describe, expect, test } from "vitest";
import {
  paymentMethodLabel,
  vaBankLabel,
} from "@/lib/scalev/payment-method-label";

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

  test("labels Scalev's flat va_* codes with the bank name", () => {
    expect(paymentMethodLabel("va_bca")).toBe("Virtual Account BCA");
    expect(paymentMethodLabel("va_bni")).toBe("Virtual Account BNI");
    expect(paymentMethodLabel("va_bri")).toBe("Virtual Account BRI");
    expect(paymentMethodLabel("va_cimb")).toBe("Virtual Account CIMB Niaga");
    expect(paymentMethodLabel("va_mandiri")).toBe("Virtual Account Mandiri");
    expect(paymentMethodLabel("va_permata")).toBe("Virtual Account Permata");
    expect(paymentMethodLabel("VA_BCA")).toBe("Virtual Account BCA");
  });

  test("keeps the plain virtual account label and unknown codes", () => {
    expect(paymentMethodLabel("va")).toBe("Virtual Account");
    expect(paymentMethodLabel("va_unknownbank")).toBe("va_unknownbank");
  });
});

describe("vaBankLabel", () => {
  test("gives the bank names buyers know", () => {
    expect(vaBankLabel("BCA")).toBe("BCA");
    expect(vaBankLabel("CIMB")).toBe("CIMB Niaga");
    expect(vaBankLabel("MANDIRI")).toBe("Mandiri");
    expect(vaBankLabel("SAHABAT_SAMPOERNA")).toBe("Bank Sahabat Sampoerna");
  });
});
