import { beforeEach, describe, expect, it, vi } from "vitest";

const { cacheLifeMock, cacheTagMock, getAdminClientMock } = vi.hoisted(() => ({
  cacheLifeMock: vi.fn(),
  cacheTagMock: vi.fn(),
  getAdminClientMock: vi.fn(),
}));

vi.mock("next/cache", () => ({
  cacheLife: cacheLifeMock,
  cacheTag: cacheTagMock,
}));

vi.mock("@/lib/supabase/admin", () => ({
  getAdminClient: getAdminClientMock,
}));

import {
  LANDING_CMS_CACHE_TAG,
  PUBLIC_SERVICES_CACHE_TAG,
} from "@/lib/cache-tags";
import { createFakeDb, runningPromotion, serviceRow, type FakeDb, type Row } from "@/lib/catalog/__tests__/fakeDb";
import { DEFAULT_LANDING_COPY } from "@/lib/landingCopy";
import { getPublicLandingData } from "@/lib/publicLandingData";
import { getPublicServiceById, toService } from "@/lib/publicServices";

let db: FakeDb;
const hero = { key: "hero_image_url", value: "https://example.com/hero.webp" };
const testimonials = [{ id: "testimonial-1", name: "Ayu", is_active: true, sort_order: 1 }];

function seed(extra: Record<string, Row[]> = {}) {
  db = createFakeDb({
    services: [
      serviceRow({ location_id: "l1" }),
      serviceRow({ id: "b1", name: "Paket", kind: "bundle", base_price: 900000, list_price: 1200000 }),
      serviceRow({ id: "off", is_active: false }),
    ],
    service_locations: [{ id: "l1", name: "Lantai 2", sort_order: 1 }],
    service_components: [
      { bundle_id: "b1", component_id: null, label: "Bebas Pilih", quantity: 1, duration: null, unit_value: 280000, sort_order: 1 },
      { bundle_id: "b1", component_id: "s1", label: null, quantity: 2, duration: null, unit_value: null, sort_order: 0 },
    ],
    site_settings: [hero],
    testimonials,
    ...runningPromotion(),
    ...extra,
  });
  getAdminClientMock.mockReturnValue(db.client);
}

beforeEach(() => {
  vi.clearAllMocks();
  seed();
});

describe("getPublicLandingData", () => {
  it("loads active services with catalog data through a short-lived cache", async () => {
    const data = await getPublicLandingData();

    expect(data).toMatchObject({ heroImageUrl: hero.value, testimonials, landingCopy: DEFAULT_LANDING_COPY });
    expect(data.services.map(toService)).toMatchObject([
      {
        id: "s1",
        kind: "single",
        price: 400000,
        basePrice: 500000,
        compareAtPrice: 500000,
        promotion: { id: "p1", name: "Flash Sale 1.1" },
        location: "Lantai 2",
        sessionCount: 1,
      },
      {
        id: "b1",
        kind: "bundle",
        compareAtPrice: 1200000,
        promotion: null,
        sessionCount: 3,
        components: [
          { name: "Balinese Massage", quantity: 2, duration: 90 },
          { name: "Bebas Pilih", quantity: 1, duration: null },
        ],
      },
    ]);
    expect(cacheLifeMock).toHaveBeenCalledWith("minutes");
    expect(cacheTagMock).toHaveBeenCalledWith(PUBLIC_SERVICES_CACHE_TAG, LANDING_CMS_CACHE_TAG);
  });

  it("does not select testimonial initials", async () => {
    await getPublicLandingData();
    const select = db.calls.find((c) => c.table === "testimonials")?.select;
    expect(select).toContain("name");
    expect(select).not.toContain("initials");
  });

  it("falls back to default landing copy when stored JSON is invalid", async () => {
    seed({ site_settings: [hero, { key: "landing_hero", value: "{bad-json" }] });
    await expect(getPublicLandingData()).resolves.toEqual(
      expect.objectContaining({ heroImageUrl: hero.value, landingCopy: DEFAULT_LANDING_COPY })
    );
  });

  it.each(["services", "service_catalog", "site_settings", "testimonials"])(
    "rejects when the %s read fails",
    async (table) => {
      db.failures[`${table}.select`] = { message: "read failed" };
      await expect(getPublicLandingData()).rejects.toMatchObject({ message: "read failed" });
    }
  );
});

describe("getPublicServiceById", () => {
  it("uses a short-lived cache and hides inactive services", async () => {
    await expect(getPublicServiceById("s1")).resolves.toMatchObject({ price: 400000 });
    expect(cacheLifeMock).toHaveBeenCalledWith("minutes");
    await expect(getPublicServiceById("off")).resolves.toBeNull();
  });

  it("treats a malformed id as missing", async () => {
    db.failures["services.select"] = { message: "bad uuid", code: "22P02" };
    await expect(getPublicServiceById("bad")).resolves.toBeNull();
  });
});
