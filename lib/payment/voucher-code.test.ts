import { describe, expect, test } from "vitest";
import { VOUCHER_CODE_PATTERN } from "@/lib/payment/voucher-code";

describe("VOUCHER_CODE_PATTERN", () => {
  test("accepts the KSP-YYYY-XXXXXXXX format", () => {
    expect(VOUCHER_CODE_PATTERN.test("KSP-2024-ABCD1234")).toBe(true);
  });

  test.each(["ksp-2024-abcd1234", "KSP-24-ABCD1234", "KSP-2024-ABCD123", "KSP-2024-ABCD123!"])(
    "rejects %s",
    (code) => {
      expect(VOUCHER_CODE_PATTERN.test(code)).toBe(false);
    }
  );
});
