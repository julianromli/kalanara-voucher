import { describe, expect, it } from "vitest";
import { compareAtPrice, legacyCategoryFor } from "@/lib/catalog/pricing";
import {
  discountedPrice,
  formatJakartaDateTime,
  fromJakartaInput,
  promotionStatus,
  toJakartaInput,
} from "@/lib/catalog/promotions";
import { catalogErrorMessage, validateServiceUpdate } from "@/lib/catalog/validation";

describe("promotion helpers", () => {
  it("converts between instants and Jakarta wall time", () => {
    expect(toJakartaInput("2027-01-01T20:30:15.123+00:00")).toBe("2027-01-02T03:30");
    expect(fromJakartaInput("2027-01-02T03:30")).toBe("2027-01-01T20:30:00.000Z");
    expect(fromJakartaInput("2027-02-31T10:00")).toBeNull();
    expect(fromJakartaInput("")).toBeNull();
    expect(formatJakartaDateTime("2027-01-01T20:30:00Z")).toMatch(/2 Jan 2027.*03[.:]30 WIB/);
  });

  it("derives the status", () => {
    const window = { is_active: true, starts_at: "2027-01-01T00:00:00Z", ends_at: "2027-01-02T00:00:00Z" };
    expect(promotionStatus(window, Date.parse("2026-12-31T00:00:00Z"))).toBe("scheduled");
    expect(promotionStatus(window, Date.parse(window.starts_at))).toBe("running");
    expect(promotionStatus(window, Date.parse(window.ends_at))).toBe("ended");
    expect(promotionStatus({ ...window, is_active: false })).toBe("inactive");
  });

  it("applies a percentage", () => {
    expect(discountedPrice(235000, 10)).toBe(211500);
    expect(discountedPrice(100000, 0)).toBeNull();
    expect(discountedPrice(100000, 100)).toBeNull();
    expect(discountedPrice(100, 0.1)).toBeNull();
  });
});

describe("catalog helpers", () => {
  it("mirrors the database pricing and category rules", () => {
    expect(compareAtPrice(100, 100, null)).toBeNull();
    expect(compareAtPrice(90, 100, null)).toBe(100);
    expect(compareAtPrice(90, 100, 150)).toBe(150);
    expect(legacyCategoryFor("bundle", "facial")).toBe("PACKAGE");
    expect(legacyCategoryFor("single", "body-treatment")).toBe("BODY_TREATMENT");
  });

  it("validates only the fields present in an update", () => {
    expect(validateServiceUpdate({ list_price: null })).toEqual({ ok: true, data: { list_price: null } });
    expect(validateServiceUpdate(null)).toMatchObject({ ok: false });
    expect(validateServiceUpdate({ base_price: 10.5 })).toMatchObject({ ok: false });
  });

  it("falls back for unknown database errors", () => {
    expect(catalogErrorMessage({ message: "boom" }, "Gagal")).toBe("Gagal");
    expect(catalogErrorMessage(null, "Gagal")).toBe("Gagal");
  });
});
