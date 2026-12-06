import { describe, expect, test } from "vitest";
import {
  scalevOrderPaymentMethod,
  splitScalevPaymentCodes,
} from "@/lib/scalev/payment-codes";

describe("splitScalevPaymentCodes", () => {
  test("turns Scalev's flat va_* codes into one va method plus bank codes", () => {
    expect(
      splitScalevPaymentCodes([
        "invoice",
        "qris",
        "va_bca",
        "va_bni",
        "va_bri",
        "va_cimb",
        "va_mandiri",
        "va_permata",
      ])
    ).toEqual({
      paymentMethods: ["invoice", "qris", "va"],
      vaBanks: ["BCA", "BNI", "BRI", "CIMB", "MANDIRI", "PERMATA"],
    });
  });

  test("keeps a plain va code and per-wallet codes working", () => {
    expect(splitScalevPaymentCodes(["qris", "va", "ovo"])).toEqual({
      paymentMethods: ["qris", "va", "ovo"],
      vaBanks: [],
    });
  });

  test("ignores codes we cannot pay with and banks we do not know", () => {
    expect(
      splitScalevPaymentCodes(["qris", "payment_link", "va_unknownbank", "cod"])
    ).toEqual({ paymentMethods: ["qris"], vaBanks: [] });
  });

  test("does not offer va for a va_* code we cannot map", () => {
    expect(splitScalevPaymentCodes(["va_unknownbank"]).paymentMethods).toEqual(
      []
    );
  });

  test("handles a non-array response", () => {
    expect(splitScalevPaymentCodes(null)).toEqual({
      paymentMethods: [],
      vaBanks: [],
    });
  });

  test("keeps multi-word banks", () => {
    expect(splitScalevPaymentCodes(["va_sahabat_sampoerna"])).toEqual({
      paymentMethods: ["va"],
      vaBanks: ["SAHABAT_SAMPOERNA"],
    });
  });
});

describe("scalevOrderPaymentMethod", () => {
  test("sends the flat va_<bank> code Scalev lists for a virtual account", () => {
    expect(
      scalevOrderPaymentMethod({ paymentMethod: "va", subPaymentMethod: "CIMB" })
    ).toBe("va_cimb");
    expect(
      scalevOrderPaymentMethod({
        paymentMethod: "va",
        subPaymentMethod: "SAHABAT_SAMPOERNA",
      })
    ).toBe("va_sahabat_sampoerna");
  });

  test("leaves every other method exactly as it was", () => {
    expect(scalevOrderPaymentMethod({ paymentMethod: "qris" })).toBe("qris");
    expect(scalevOrderPaymentMethod({ paymentMethod: "ovo" })).toBe("ovo");
  });

  test("keeps a bare va when no bank was chosen", () => {
    expect(scalevOrderPaymentMethod({ paymentMethod: "va" })).toBe("va");
  });
});
