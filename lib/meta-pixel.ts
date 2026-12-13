export const FBEVENTS_SRC = "https://connect.facebook.net/en_US/fbevents.js";

export interface FbqStub {
  (...args: unknown[]): void;
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[];
  push: FbqStub;
  loaded: boolean;
  version: string;
}

export type PixelWindow = Window & {
  fbq?: FbqStub;
  _fbq?: FbqStub;
};

/**
 * Installs the standard `fbq` queue stub from Meta's base snippet, without the
 * snippet's script tag (MetaPixel loads fbevents.js with next/script). Calls
 * made before the library loads are queued and replayed by fbevents.js once
 * it loads. Returns true when the stub was installed, false
 * when an `fbq` already exists (so callers do not init twice).
 */
export function installFbqStub(win: PixelWindow): boolean {
  if (win.fbq) {
    return false;
  }

  const stub = function () {
    // The queue holds the raw `arguments` objects, exactly like Meta's snippet,
    // because fbevents.js replays that shape.
    // eslint-disable-next-line prefer-rest-params
    const args = arguments;
    if (stub.callMethod) {
      stub.callMethod(...Array.from(args));
    } else {
      stub.queue.push(args);
    }
  } as unknown as FbqStub;

  win.fbq = stub;
  if (!win._fbq) {
    win._fbq = stub;
  }
  stub.push = stub;
  stub.loaded = true;
  stub.version = "2.0";
  stub.queue = [];

  return true;
}

export type PixelEventName = "ViewContent" | "AddToCart" | "InitiateCheckout";

export interface PixelProductParams {
  id: string;
  name: string;
  price: number;
}

/** Standard Meta params for one voucher package, priced in IDR. */
export function buildProductEventParams(product: PixelProductParams) {
  return {
    content_ids: [product.id],
    content_name: product.name,
    content_type: "product",
    contents: [{ id: product.id, quantity: 1 }],
    value: product.price,
    currency: "IDR",
  };
}

/**
 * Sends a standard event through the pixel that the marketing layout mounted.
 * Does nothing when no pixel is on the page (checkout, admin, tests), so it is
 * safe to call from shared components.
 */
export function trackPixelEvent(
  win: PixelWindow,
  eventName: PixelEventName,
  params: Record<string, unknown>
): boolean {
  if (typeof win.fbq !== "function") {
    return false;
  }
  win.fbq("track", eventName, params);
  return true;
}
