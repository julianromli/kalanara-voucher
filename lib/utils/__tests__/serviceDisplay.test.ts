import { describe, expect, it } from "vitest";
import type { Service } from "@/lib/types";
import {
  describeService,
  isBundleService,
  serviceCountdownEnd,
  displayServiceName,
  initialsFromName,
  splitServiceDescription,
} from "@/lib/utils/serviceDisplay";

describe("splitServiceDescription", () => {
  it("lifts the leaked harga normal line out of the description", () => {
    const parts = splitServiceDescription(
      "HARGA NORMAL : RP 250.000,-\nFoot-bath, Reflexology Hot Stone (60’)",
      250000
    );

    expect(parts.body).toBe("Foot-bath, Reflexology Hot Stone (60’)");
    expect(parts.listPrice).toBeNull();
  });

  it("keeps the list price only when it is a real discount", () => {
    const parts = splitServiceDescription(
      "Harga Normal : Rp 1.100.000,-\n\nDay 1 \nFoot-bath, Body Massage",
      900000
    );

    expect(parts.listPrice).toBe(1100000);
    expect(parts.body).toBe("Day 1 · Foot-bath, Body Massage");
  });

  it("drops the savings line, which the card already shows", () => {
    expect(
      splitServiceDescription(
        "Harga Normal : Rp 690.000,-\nHemat : Rp  103.500,-\n\nFootbath, Body Massage",
        586500
      )
    ).toEqual({ listPrice: 690000, body: "Footbath, Body Massage" });
  });

  it("leaves descriptions without a list price alone", () => {
    expect(
      splitServiceDescription("Footbath, Manicure, Pedicure\n", 210000)
    ).toEqual({ listPrice: null, body: "Footbath, Manicure, Pedicure" });
    expect(splitServiceDescription(null, 1000)).toEqual({
      listPrice: null,
      body: "",
    });
  });
});

describe("displayServiceName", () => {
  it("drops a duration suffix that matches the card meta", () => {
    expect(displayServiceName("Me Time (90 menit)", 90)).toBe("Me Time");
    expect(displayServiceName("Love Birds 3 (2 Hari)", 120)).toBe(
      "Love Birds 3 (2 Hari)"
    );
    expect(displayServiceName("Deep Sleep (120 menit)", 90)).toBe(
      "Deep Sleep (120 menit)"
    );
  });
});

describe("initialsFromName", () => {
  it("builds two-letter initials", () => {
    expect(initialsFromName("Arika R.")).toBe("AR");
    expect(initialsFromName("Sari")).toBe("S");
    expect(initialsFromName("  ")).toBe("?");
  });
});

describe("describeService", () => {
  const base: Service = {
    id: "s",
    name: "Paket",
    description: "",
    duration: 90,
    price: 400000,
    category: { id: "c", slug: "bundle-package", name: "Bundle Package", isActive: true },
    image: "",
    kind: "bundle",
    compareAtPrice: 500000,
    sessionCount: 4,
    components: [
      { name: "Deep Sleep", quantity: 2, duration: 120 },
      { name: "Bebas Pilih", quantity: 1, duration: null },
      { name: "Bebas Pilih", quantity: 1, duration: null },
    ],
  };

  it("uses catalog data over parsed text", () => {
    const display = describeService({ ...base, description: "Harga Normal : Rp 900.000,-\nIsi" });
    expect(display).toMatchObject({ listPrice: 500000, savings: { amount: 100000, percent: 20 }, body: "Isi" });
    expect(describeService({ ...base, compareAtPrice: null, description: "Harga Normal : Rp 900.000,-" }).listPrice).toBeNull();
  });

  it("groups by kind and falls back to the category only without it", () => {
    expect(isBundleService({ ...base, kind: "single" })).toBe(false);
    expect(isBundleService({ ...base, category: { ...base.category, slug: "x", name: "X" } })).toBe(true);
    expect(isBundleService({ ...base, kind: undefined })).toBe(true);
  });

  it("folds repeated content lines into the bundle contents", () => {
    const display = describeService({
      ...base,
      description:
        "Favorit:\n2x Voucher Deep Sleep 120 menit (Footbath, Body Scrub)\n1x Bebas Pilih @280 rb\n1x Teh hangat\nBerlaku 3 bulan.",
    });
    expect(display.contents).toEqual([
      { name: "Deep Sleep", quantity: 2, duration: 120, detail: "Footbath, Body Scrub" },
      { name: "Bebas Pilih", quantity: 2, duration: null, detail: null },
    ]);
    expect(display.body).toBe("Favorit · 1x Teh hangat · Berlaku 3 bulan.");
    expect(display.sessionCount).toBe(4);
  });

  it("shows the location once", () => {
    expect(describeService({ ...base, location: "Bundle Package" }).meta).toEqual(["Bundle Package"]);
    expect(describeService({ ...base, location: "Lantai 2" }).meta).toEqual(["Bundle Package", "Lantai 2"]);
  });

  it("prefers the service's own promotion end", () => {
    const promotion = { id: "p", name: "Promo", endsAt: "2027-01-02T00:00:00Z" };
    expect(serviceCountdownEnd({ ...base, promotion }, "site")).toBe(promotion.endsAt);
    expect(serviceCountdownEnd(base, "site")).toBe("site");
    expect(serviceCountdownEnd(base)).toBeNull();
  });
});
