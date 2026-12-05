import { afterEach, describe, expect, test, vi } from "vitest";
import {
  VOUCHER_CODE_ALPHABET,
  VOUCHER_CODE_PATTERN,
  generateVoucherCode,
} from "@/lib/payment/voucher-code";

describe("generateVoucherCode", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("keeps the KSP-YYYY-XXXXXXXX format so existing codes, QR scans and the DB check stay valid", () => {
    const code = generateVoucherCode(new Date("2026-12-05T03:00:00.000Z"));

    expect(code).toMatch(/^KSP-2026-[A-Z0-9]{8}$/);
    expect(VOUCHER_CODE_PATTERN.test(code)).toBe(true);
    expect(VOUCHER_CODE_PATTERN.test("KSP-2024-ABCD1234")).toBe(true);
  });

  test("never uses Math.random", () => {
    const mathRandom = vi.spyOn(Math, "random");

    for (let i = 0; i < 50; i += 1) {
      generateVoucherCode();
    }

    expect(mathRandom).not.toHaveBeenCalled();
  });

  test("maps each CSPRNG draw to exactly one alphabet character with no modulo bias", () => {
    const draws: Array<[number, number]> = [];
    const values = [0, 1, 2, 35, 34, 10, 25, 26];
    let index = 0;
    const randomInt = (min: number, max: number) => {
      draws.push([min, max]);
      return values[index++];
    };

    const code = generateVoucherCode(new Date("2026-01-01T00:00:00.000Z"), randomInt);

    expect(code).toBe("KSP-2026-ABC98KZ0");
    expect(draws).toEqual(Array(8).fill([0, 36]));
    expect(VOUCHER_CODE_ALPHABET).toHaveLength(36);
  });

  test("produces no collisions across a large sample", () => {
    const codes = new Set(Array.from({ length: 5000 }, () => generateVoucherCode()));
    expect(codes.size).toBe(5000);
  });
});
