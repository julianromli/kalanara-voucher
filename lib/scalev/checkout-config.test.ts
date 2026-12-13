import { beforeEach, describe, expect, test, vi } from "vitest";

const {
  getScalevCheckoutAvailabilityMock,
  fetchScalevPaymentListingMock,
  cacheLifeMock,
  cacheTagMock,
  connectionMock,
} = vi.hoisted(() => ({
  getScalevCheckoutAvailabilityMock: vi.fn(),
  fetchScalevPaymentListingMock: vi.fn(),
  cacheLifeMock: vi.fn(),
  cacheTagMock: vi.fn(),
  connectionMock: vi.fn(),
}));

// The availability mock stands in for turning a listing into availability.
vi.mock("@/lib/scalev/client", () => ({
  fetchScalevPaymentListing: fetchScalevPaymentListingMock,
  resolveScalevCheckoutAvailability: getScalevCheckoutAvailabilityMock,
}));

vi.mock("next/cache", () => ({
  cacheLife: cacheLifeMock,
  cacheTag: cacheTagMock,
}));

vi.mock("next/server", () => ({
  connection: connectionMock,
}));

const providerListing = {
  store: { id: 1, name: "Kalanara Spa", unique_id: "store-123" },
  paymentCodes: ["qris", "va_bca"],
};

describe("getScalevCheckoutConfig", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SCALEV_API_KEY", "test-api-key");
    vi.stubEnv("SCALEV_STORE_UNIQUE_ID", "store-123");
    vi.stubEnv("SCALEV_DISABLED_PAYMENT_METHODS", "invoice");
    fetchScalevPaymentListingMock.mockResolvedValue(providerListing);
    getScalevCheckoutAvailabilityMock.mockReturnValue({
      source: "provider",
      paymentMethods: ["qris", "va"],
      subPaymentMethods: ["BCA"],
    });
  });

  test("builds a serializable checkout config from current availability", async () => {
    const { getScalevCheckoutConfig } = await import(
      "@/lib/scalev/checkout-config"
    );

    const config = await getScalevCheckoutConfig();

    expect(config).toEqual({
      availability: "available",
      storeUniqueId: "store-123",
      paymentOptions: [
        { code: "qris", label: "QRIS" },
        {
          code: "va",
          label: "Virtual Account",
          subMethods: ["BCA"],
        },
      ],
      disabledPaymentMethods: ["invoice"],
      paymentNotice: undefined,
    });
    expect(() => JSON.stringify(config)).not.toThrow();
  });

  test("does not show a notice when disabled methods are filtered from a provider response", async () => {
    getScalevCheckoutAvailabilityMock.mockReturnValue({
      source: "provider",
      paymentMethods: ["qris", "ovo", "invoice"],
      subPaymentMethods: [],
    });
    const { getScalevCheckoutConfig } = await import(
      "@/lib/scalev/checkout-config"
    );

    const config = await getScalevCheckoutConfig();

    expect(config.paymentOptions.map((option) => option.code)).toEqual([
      "qris",
      "ovo",
    ]);
    expect(config.disabledPaymentMethods).toEqual(["invoice"]);
    expect(config.paymentNotice).toBeUndefined();
  });

  test("caches the provider listing for minutes under its own tag, per request", async () => {
    const { getScalevCheckoutConfig } = await import(
      "@/lib/scalev/checkout-config"
    );
    const { SCALEV_PAYMENT_OPTIONS_CACHE_TAG } = await import("@/lib/cache-tags");

    await getScalevCheckoutConfig();

    expect(connectionMock).toHaveBeenCalled();
    expect(cacheLifeMock).toHaveBeenCalledWith("minutes");
    expect(cacheTagMock).toHaveBeenCalledWith(SCALEV_PAYMENT_OPTIONS_CACHE_TAG);
    expect(fetchScalevPaymentListingMock).toHaveBeenCalledWith(expect.any(AbortSignal));
    expect(getScalevCheckoutAvailabilityMock).toHaveBeenCalledWith(providerListing);
  });

  test("falls back outside the cache when the provider listing fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchScalevPaymentListingMock.mockRejectedValue(new Error("provider down"));
    const { getScalevCheckoutConfig } = await import(
      "@/lib/scalev/checkout-config"
    );

    await getScalevCheckoutConfig();

    expect(getScalevCheckoutAvailabilityMock).toHaveBeenCalledWith(null);
    warn.mockRestore();
  });

  test("filters unknown provider methods and VA banks without widening their types", async () => {
    getScalevCheckoutAvailabilityMock.mockReturnValue({
      source: "provider",
      paymentMethods: ["qris", "crypto", "va", "qris"],
      subPaymentMethods: ["BCA", "UNKNOWN_BANK", "BNI", "BCA"],
    });
    const { getScalevCheckoutConfig } = await import(
      "@/lib/scalev/checkout-config"
    );

    const config = await getScalevCheckoutConfig();

    expect(config.paymentOptions).toEqual([
      { code: "qris", label: "QRIS" },
      {
        code: "va",
        label: "Virtual Account",
        subMethods: ["BCA", "BNI"],
      },
    ]);
  });

  test("puts QRIS first when the provider lists wallets earlier", async () => {
    getScalevCheckoutAvailabilityMock.mockReturnValue({
      source: "provider",
      paymentMethods: ["dana", "ovo", "qris"],
      subPaymentMethods: [],
    });
    const { getScalevCheckoutConfig } = await import(
      "@/lib/scalev/checkout-config"
    );

    const config = await getScalevCheckoutConfig();

    expect(config.paymentOptions.map((option) => option.code)).toEqual([
      "qris",
      "dana",
      "ovo",
    ]);
  });

  test("surfaces configured fallback options distinctly", async () => {
    getScalevCheckoutAvailabilityMock.mockReturnValue({
      source: "fallback",
      paymentMethods: ["qris", "va"],
      subPaymentMethods: ["BCA"],
    });
    const { getScalevCheckoutConfig } = await import(
      "@/lib/scalev/checkout-config"
    );

    const config = await getScalevCheckoutConfig();

    expect(config).toEqual(
      expect.objectContaining({
        availability: "fallback",
        paymentNotice:
          "Metode pembayaran dari provider belum dapat dimuat. Pilihan konfigurasi cadangan ditampilkan dan akan diperiksa kembali saat kamu melanjutkan pembayaran.",
      })
    );
  });
});
