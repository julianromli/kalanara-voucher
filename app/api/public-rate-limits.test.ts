import { NextRequest } from "next/server";
import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createScalevCheckout: vi.fn(),
  getServiceById: vi.fn(),
  validateDiscountForCheckout: vi.fn(),
  getPublicVoucherLookupByCode: vi.fn(),
  reconcilePublicOrderStatusByInternalOrderId: vi.fn(),
  resolveActiveOrderStatusSession: vi.fn(),
}));

vi.mock("@/lib/payment/checkout-service", () => ({
  createScalevCheckout: mocks.createScalevCheckout,
}));
vi.mock("@/lib/payment/order-status-sessions", () => ({
  getOrderStatusCookieName: (sessionId: string) =>
    `__Host-kalanara-status-${sessionId}`,
  ORDER_STATUS_SESSION_TTL_SECONDS: 1800,
  scheduleExpiredOrderStatusSessionCleanup: vi.fn(),
  isValidOrderStatusSessionId: () => true,
  resolveActiveOrderStatusSession: mocks.resolveActiveOrderStatusSession,
}));
vi.mock("@/lib/actions/services", () => ({
  getServiceById: mocks.getServiceById,
}));
vi.mock("@/lib/discounts/service", () => ({
  validateDiscountForCheckout: mocks.validateDiscountForCheckout,
}));
vi.mock("@/lib/payment/voucher-reads", () => ({
  getPublicVoucherLookupByCode: mocks.getPublicVoucherLookupByCode,
}));
vi.mock("@/lib/scalev/reconcile", () => ({
  reconcilePublicOrderStatusByInternalOrderId:
    mocks.reconcilePublicOrderStatusByInternalOrderId,
}));
vi.mock("@/lib/payment/whatsapp-handoff", () => ({
  withVoucherDeliveryState: async (_id: string, payload: unknown) => payload,
}));

type Handler = (request: NextRequest) => Promise<Response>;

interface RouteCase {
  name: string;
  limit: number;
  load: () => Promise<Handler>;
  request: (ip: string) => NextRequest;
}

const cases: RouteCase[] = [
  {
    name: "POST /api/scalev/create-payment",
    limit: 10,
    load: async () =>
      (await import("@/app/api/scalev/create-payment/route")).POST as Handler,
    request: (ip) =>
      new NextRequest("https://voucher.kalanaraspa.com/api/scalev/create-payment", {
        method: "POST",
        headers: { "x-forwarded-for": ip },
        body: "{}",
      }),
  },
  {
    name: "POST /api/discount-codes/preview",
    limit: 20,
    load: async () =>
      (await import("@/app/api/discount-codes/preview/route")).POST as Handler,
    request: (ip) =>
      new NextRequest("https://voucher.kalanaraspa.com/api/discount-codes/preview", {
        method: "POST",
        headers: { "x-forwarded-for": ip },
        body: "{}",
      }),
  },
  {
    name: "GET /api/vouchers/public-lookup",
    limit: 30,
    load: async () =>
      (await import("@/app/api/vouchers/public-lookup/route")).GET as Handler,
    request: (ip) =>
      new NextRequest(
        "https://voucher.kalanaraspa.com/api/vouchers/public-lookup?code=KSP-2026-AAAAAAAA",
        { headers: { "x-forwarded-for": ip } }
      ),
  },
  {
    name: "POST /api/orders/public-status",
    limit: 60,
    load: async () =>
      (await import("@/app/api/orders/public-status/route")).POST as Handler,
    request: (ip) =>
      new NextRequest("https://voucher.kalanaraspa.com/api/orders/public-status", {
        method: "POST",
        headers: { "x-forwarded-for": ip },
        body: "{}",
      }),
  },
];

describe("public endpoint rate limits", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.createScalevCheckout.mockResolvedValue({
      success: false,
      status: 400,
      body: { success: false, error: "x", errorCode: "INVALID_CHECKOUT_DATA" },
    });
    mocks.getPublicVoucherLookupByCode.mockResolvedValue(null);
  });

  test.each(cases)(
    "$name returns 429 after $limit requests per minute from one IP",
    async ({ load, request, limit, name }) => {
      const handler = await load();
      const ip = `203.0.113.${cases.findIndex((c) => c.name === name) + 10}`;

      for (let i = 0; i < limit; i += 1) {
        const response = await handler(request(ip));
        expect(response.status).not.toBe(429);
      }

      const blocked = await handler(request(ip));
      expect(blocked.status).toBe(429);
      expect(blocked.headers.get("Retry-After")).toBe("60");
      await expect(blocked.json()).resolves.toMatchObject({
        errorCode: "RATE_LIMITED",
      });

      const otherIp = await handler(request("198.51.100.77"));
      expect(otherIp.status).not.toBe(429);
    }
  );

  test("blocked create-payment requests never reach the checkout service", async () => {
    const handler = (await import("@/app/api/scalev/create-payment/route"))
      .POST as Handler;
    const ip = "203.0.113.200";
    for (let i = 0; i < 10; i += 1) {
      await handler(cases[0].request(ip));
    }
    mocks.createScalevCheckout.mockClear();

    await handler(cases[0].request(ip));

    expect(mocks.createScalevCheckout).not.toHaveBeenCalled();
  });
});
