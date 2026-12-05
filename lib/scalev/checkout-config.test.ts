import { beforeEach, describe, expect, test, vi } from "vitest";

const { getScalevCheckoutAvailabilityMock } = vi.hoisted(() => ({
  getScalevCheckoutAvailabilityMock: vi.fn(),
}));

vi.mock("@/lib/scalev/client", () => ({
  getScalevCheckoutAvailability: getScalevCheckoutAvailabilityMock,
}));

describe("getScalevCheckoutConfig", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SCALEV_API_KEY", "test-api-key");
    vi.stubEnv("SCALEV_STORE_UNIQUE_ID", "store-123");
    vi.stubEnv("SCALEV_DISABLED_PAYMENT_METHODS", "invoice");
    getScalevCheckoutAvailabilityMock.mockResolvedValue({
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
    getScalevCheckoutAvailabilityMock.mockResolvedValue({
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

  test("does not cache provider availability between loader calls", async () => {
    const { getScalevCheckoutConfig } = await import(
      "@/lib/scalev/checkout-config"
    );

    await getScalevCheckoutConfig();
    await getScalevCheckoutConfig();

    expect(getScalevCheckoutAvailabilityMock).toHaveBeenCalledTimes(2);
  });

  test("bounds provider availability loading with an abort signal", async () => {
    const { getScalevCheckoutConfig } = await import(
      "@/lib/scalev/checkout-config"
    );

    await getScalevCheckoutConfig();

    expect(getScalevCheckoutAvailabilityMock).toHaveBeenCalledWith(
      expect.any(AbortSignal)
    );
  });

  test("filters unknown provider methods and VA banks without widening their types", async () => {
    getScalevCheckoutAvailabilityMock.mockResolvedValue({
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
    getScalevCheckoutAvailabilityMock.mockResolvedValue({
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
    getScalevCheckoutAvailabilityMock.mockResolvedValue({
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
