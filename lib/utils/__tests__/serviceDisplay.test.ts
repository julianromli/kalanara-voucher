import { describe, expect, it } from "vitest";
import {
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
