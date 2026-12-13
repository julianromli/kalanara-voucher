import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { installFbqStub, type PixelWindow } from "@/lib/meta-pixel";

const win = window as PixelWindow;

/** Mimics what fbevents.js does on load: take over fbq and replay the queue. */
function simulateFbeventsLoad() {
  const stub = win.fbq!;
  const replayed: unknown[][] = [];
  stub.callMethod = (...args: unknown[]) => {
    replayed.push(args);
  };
  const pending = stub.queue.splice(0, stub.queue.length) as ArrayLike<unknown>[];
  for (const entry of pending) {
    stub.callMethod(...Array.from(entry));
  }
  return replayed;
}

beforeEach(() => {
  delete win.fbq;
  delete win._fbq;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("installFbqStub", () => {
  test("queues events fired before fbevents.js loads, in order", () => {
    expect(installFbqStub(win)).toBe(true);

    win.fbq!("init", "123");
    win.fbq!("track", "PageView");
    win.fbq!("track", "Purchase", { value: 10000, currency: "IDR" });

    expect(win.fbq!.queue.map((entry) => Array.from(entry as ArrayLike<unknown>))).toEqual([
      ["init", "123"],
      ["track", "PageView"],
      ["track", "Purchase", { value: 10000, currency: "IDR" }],
    ]);
  });

  test("flushes the queued events once the library takes over, then calls go straight through", () => {
    installFbqStub(win);
    win.fbq!("init", "123");
    win.fbq!("track", "PageView");

    const replayed = simulateFbeventsLoad();
    expect(replayed).toEqual([
      ["init", "123"],
      ["track", "PageView"],
    ]);
    expect(win.fbq!.queue).toHaveLength(0);

    win.fbq!("track", "Lead");
    expect(replayed.at(-1)).toEqual(["track", "Lead"]);
    expect(win.fbq!.queue).toHaveLength(0);
  });

  test("does not replace an existing fbq", () => {
    installFbqStub(win);
    const first = win.fbq;

    expect(installFbqStub(win)).toBe(false);
    expect(win.fbq).toBe(first);
  });
});

describe("trackPixelEvent", () => {
  test("sends a standard event through an existing pixel", async () => {
    const { trackPixelEvent, buildProductEventParams } = await import("@/lib/meta-pixel");
    const fbq = vi.fn();
    const pixelWindow = { fbq } as unknown as PixelWindow;

    const params = buildProductEventParams({ id: "svc-1", name: "Me Time", price: 207000 });
    expect(trackPixelEvent(pixelWindow, "AddToCart", params)).toBe(true);
    expect(fbq).toHaveBeenCalledWith("track", "AddToCart", {
      content_ids: ["svc-1"],
      content_name: "Me Time",
      content_type: "product",
      contents: [{ id: "svc-1", quantity: 1 }],
      value: 207000,
      currency: "IDR",
    });
  });

  test("is a no-op where no pixel was mounted", async () => {
    const { trackPixelEvent } = await import("@/lib/meta-pixel");
    expect(trackPixelEvent({} as PixelWindow, "ViewContent", {})).toBe(false);
  });
});
