import "server-only";

import { createHash } from "node:crypto";

const GRAPH_API_VERSION = "v21.0";
const REQUEST_TIMEOUT_MS = 3000;
const DEFAULT_PIXEL_ID = "2002201520606043";
const DEFAULT_SITE_URL = "https://voucher.kalanaraspa.com";

export interface MetaPurchaseOrder {
  id: string;
  customer_email: string;
  customer_phone: string;
  total_amount: number;
  service_id: string | null;
  payment_transaction_time?: string | null;
}

export type MetaPurchaseResult =
  | { status: "skipped"; reason: "missing_access_token" }
  | { status: "sent" }
  | { status: "failed"; reason: string };

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function normalizeEmail(email: string): string | null {
  const normalized = email.trim().toLowerCase();
  return normalized.includes("@") ? normalized : null;
}

/** Meta wants digits only with the country code: 0812… and +62812… become 62812…. */
export function normalizeIndonesianPhone(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("62")) return digits;
  if (digits.startsWith("0")) return `62${digits.slice(1)}`;
  if (digits.startsWith("8")) return `62${digits}`;
  return digits;
}

function toEventTime(value: string | null | undefined, now: Date): number {
  const parsed = value ? Date.parse(value) : Number.NaN;
  const nowSeconds = Math.floor(now.getTime() / 1000);
  if (!Number.isFinite(parsed)) return nowSeconds;
  // Meta rejects events from the future and older than 7 days.
  return Math.min(Math.floor(parsed / 1000), nowSeconds);
}

export function buildMetaPurchaseEvent(order: MetaPurchaseOrder, now = new Date()) {
  const email = normalizeEmail(order.customer_email);
  const phone = normalizeIndonesianPhone(order.customer_phone);
  const siteUrl = process.env.NEXT_PUBLIC_APP_URL || DEFAULT_SITE_URL;

  return {
    event_name: "Purchase",
    event_time: toEventTime(order.payment_transaction_time, now),
    // Stable per order: Meta drops repeats of the same id, so webhook retries
    // never count a sale twice.
    event_id: `purchase-${order.id}`,
    action_source: "website",
    event_source_url: siteUrl,
    user_data: {
      ...(email ? { em: [sha256(email)] } : {}),
      ...(phone ? { ph: [sha256(phone)] } : {}),
      external_id: [sha256(order.id)],
    },
    custom_data: {
      currency: "IDR",
      value: order.total_amount,
      order_id: order.id,
      ...(order.service_id
        ? {
            content_ids: [order.service_id],
            content_type: "product",
          }
        : {}),
    },
  };
}

/**
 * Reports a paid order to Meta as a server-side Purchase. Off until
 * META_CAPI_ACCESS_TOKEN is set. Never throws: a Meta outage must not fail
 * the payment webhook.
 */
export async function sendMetaPurchaseEvent(
  order: MetaPurchaseOrder,
  fetchImpl: typeof fetch = fetch
): Promise<MetaPurchaseResult> {
  const accessToken = process.env.META_CAPI_ACCESS_TOKEN;
  if (!accessToken) {
    return { status: "skipped", reason: "missing_access_token" };
  }

  const pixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID || DEFAULT_PIXEL_ID;
  const testEventCode = process.env.META_CAPI_TEST_EVENT_CODE;
  const body = {
    data: [buildMetaPurchaseEvent(order)],
    ...(testEventCode ? { test_event_code: testEventCode } : {}),
  };

  try {
    const response = await fetchImpl(
      `https://graph.facebook.com/${GRAPH_API_VERSION}/${pixelId}/events?access_token=${encodeURIComponent(accessToken)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }
    );

    if (!response.ok) {
      console.error(`[Meta CAPI] Purchase rejected with HTTP ${response.status}`);
      return { status: "failed", reason: `http_${response.status}` };
    }

    return { status: "sent" };
  } catch {
    console.error("[Meta CAPI] Purchase request failed");
    return { status: "failed", reason: "network_error" };
  }
}
