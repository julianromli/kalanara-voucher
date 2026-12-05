import { describe, expect, test } from "vitest";
import { formatJakartaPaymentDeadline, formatVoucherExpiryDate } from "@/lib/format-date";

describe("formatVoucherExpiryDate", () => {
  test("formats an unambiguous Indonesian date in Asia/Jakarta", () => {
    expect(formatVoucherExpiryDate("2027-03-06T00:00:00.000Z")).toBe(
      "6 Maret 2027"
    );
  });

  test("uses Asia/Jakarta even when the host timezone is UTC", () => {
    // 17:00 UTC on 5 March is already 6 March in Jakarta.
    expect(formatVoucherExpiryDate("2027-03-05T17:00:00.000Z")).toBe(
      "6 Maret 2027"
    );
  });

  test("accepts a Date instance", () => {
    expect(formatVoucherExpiryDate(new Date("2026-03-12T04:05:55.854Z"))).toBe(
      "12 Maret 2026"
    );
  });

  test("returns an empty string for an invalid date", () => {
    expect(formatVoucherExpiryDate("not-a-date")).toBe("");
  });
});

describe("formatJakartaPaymentDeadline", () => {
  test("formats time and date in Asia/Jakarta as id-ID", () => {
    expect(formatJakartaPaymentDeadline("2026-12-05T22:29:00.000Z")).toBe(
      "05.29 WIB, 6 Desember 2026"
    );
  });

  test("returns an empty string for an invalid date", () => {
    expect(formatJakartaPaymentDeadline("not-a-date")).toBe("");
  });
});
