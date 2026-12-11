export const FBEVENTS_SRC = "https://connect.facebook.net/en_US/fbevents.js";

/** Idle-callback budget: load the pixel at the latest after this many ms. */
const IDLE_TIMEOUT_MS = 4000;
const FALLBACK_DELAY_MS = 2000;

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
 * Installs the same `fbq` queue stub Meta's snippet installs, without loading
 * fbevents.js. Calls made before the library loads are queued and replayed by
 * fbevents.js once it loads. Returns true when the stub was installed, false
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

/**
 * Injects fbevents.js once the page has finished loading and the browser is
 * idle, so the pixel does not compete with rendering and hydration.
 * Returns a cleanup function that cancels a not-yet-started load.
 */
export function loadFbeventsWhenIdle(win: PixelWindow, doc: Document): () => void {
  let cancelled = false;
  let idleHandle: number | undefined;
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  const inject = () => {
    if (cancelled) return;
    if (doc.querySelector(`script[src="${FBEVENTS_SRC}"]`)) return;
    const script = doc.createElement("script");
    script.async = true;
    script.src = FBEVENTS_SRC;
    doc.head.appendChild(script);
  };

  const schedule = () => {
    if (cancelled) return;
    if (typeof win.requestIdleCallback === "function") {
      idleHandle = win.requestIdleCallback(inject, { timeout: IDLE_TIMEOUT_MS });
    } else {
      timeoutHandle = setTimeout(inject, FALLBACK_DELAY_MS);
    }
  };

  const waitForLoad = doc.readyState !== "complete";
  if (waitForLoad) {
    win.addEventListener("load", schedule, { once: true });
  } else {
    schedule();
  }

  return () => {
    cancelled = true;
    win.removeEventListener("load", schedule);
    if (idleHandle !== undefined && typeof win.cancelIdleCallback === "function") {
      win.cancelIdleCallback(idleHandle);
    }
    if (timeoutHandle !== undefined) {
      clearTimeout(timeoutHandle);
    }
  };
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
