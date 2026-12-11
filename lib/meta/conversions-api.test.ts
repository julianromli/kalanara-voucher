import { createHash } from "node:crypto";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  buildMetaPurchaseEvent,
  normalizeIndonesianPhone,
  sendMetaPurchaseEvent,
  type MetaPurchaseOrder,
} from "@/lib/meta/conversions-api";

const sha = (value: string) => createHash("sha256").update(value).digest("hex");

const order: MetaPurchaseOrder = {
  id: "order-1",
  customer_email: "  Bunda@Example.com ",
  customer_phone: "0812-3456-7890",
  total_amount: 649000,
  service_id: "service-trio",
  payment_transaction_time: "2026-12-12T03:00:00.000Z",
};

afterEach(() => {
  delete process.env.META_CAPI_ACCESS_TOKEN;
  delete process.env.META_CAPI_TEST_EVENT_CODE;
});

describe("normalizeIndonesianPhone", () => {
  test.each([
    ["0812-3456-7890", "6281234567890"],
    ["+62 812 3456 7890", "6281234567890"],
    ["81234567890", "6281234567890"],
    ["", null],
  ])("%s -> %s", (input, expected) => {
    expect(normalizeIndonesianPhone(input)).toBe(expected);
  });
});

describe("buildMetaPurchaseEvent", () => {
  test("hashes customer data and keeps a per-order event id", () => {
    const event = buildMetaPurchaseEvent(order, new Date("2026-12-12T04:00:00Z"));

    expect(event).toMatchObject({
      event_name: "Purchase",
      event_id: "purchase-order-1",
      action_source: "website",
      event_time: Date.parse("2026-12-12T03:00:00.000Z") / 1000,
      user_data: {
        em: [sha("bunda@example.com")],
        ph: [sha("6281234567890")],
        external_id: [sha("order-1")],
      },
      custom_data: {
        currency: "IDR",
        value: 649000,
        order_id: "order-1",
        content_ids: ["service-trio"],
      },
    });
    expect(JSON.stringify(event)).not.toContain("example.com");
  });

  test("never dates an event in the future", () => {
    const now = new Date("2026-12-12T00:00:00Z");
    const event = buildMetaPurchaseEvent(order, now);
    expect(event.event_time).toBe(now.getTime() / 1000);
  });
});

describe("sendMetaPurchaseEvent", () => {
  test("does nothing without an access token", async () => {
    const fetchMock = vi.fn();
    await expect(sendMetaPurchaseEvent(order, fetchMock)).resolves.toEqual({
      status: "skipped",
      reason: "missing_access_token",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("posts the event to the pixel with the test code when set", async () => {
    process.env.META_CAPI_ACCESS_TOKEN = "token-1";
    process.env.META_CAPI_TEST_EVENT_CODE = "TEST123";
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));

    await expect(sendMetaPurchaseEvent(order, fetchMock)).resolves.toEqual({
      status: "sent",
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("/2002201520606043/events?access_token=token-1");
    const body = JSON.parse(init.body);
    expect(body.test_event_code).toBe("TEST123");
    expect(body.data[0].event_id).toBe("purchase-order-1");
  });

  test("reports failure instead of throwing", async () => {
    process.env.META_CAPI_ACCESS_TOKEN = "token-1";
    const rejected = vi.fn().mockRejectedValue(new Error("down"));
    const badStatus = vi.fn().mockResolvedValue(new Response("{}", { status: 400 }));

    await expect(sendMetaPurchaseEvent(order, rejected)).resolves.toEqual({
      status: "failed",
      reason: "network_error",
    });
    await expect(sendMetaPurchaseEvent(order, badStatus)).resolves.toEqual({
      status: "failed",
      reason: "http_400",
    });
  });
});
