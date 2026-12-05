import "server-only";

import { NextResponse } from "next/server";
import {
  createRateLimiter,
  getClientIp,
  type RateLimiter,
} from "@/lib/rate-limit";

const WINDOW_MS = 60_000;

/**
 * Per-IP limits for unauthenticated public endpoints.
 *
 * These use the existing in-memory limiter, so each serverless instance keeps
 * its own window. That blunts scripted abuse from one client but is not a
 * global guarantee; a shared store (or the hosting firewall) is the follow-up.
 */
export const publicRateLimiters = {
  // Each call creates a Scalev order and may sync catalog products.
  createPayment: createRateLimiter({ limit: 10, windowMs: WINDOW_MS }),
  // Blocks discount-code guessing.
  discountPreview: createRateLimiter({ limit: 20, windowMs: WINDOW_MS }),
  // Blocks voucher-code enumeration.
  voucherLookup: createRateLimiter({ limit: 30, windowMs: WINDOW_MS }),
  // The success page polls every 2.5s (24/min), so allow two open tabs.
  orderStatus: createRateLimiter({ limit: 60, windowMs: WINDOW_MS }),
} satisfies Record<string, RateLimiter>;

export function rejectIfRateLimited(
  limiter: RateLimiter,
  request: Request
): NextResponse | null {
  if (limiter(getClientIp(request))) {
    return null;
  }

  return NextResponse.json(
    {
      success: false,
      error: "Terlalu banyak permintaan. Silakan coba lagi sebentar lagi.",
      errorCode: "RATE_LIMITED",
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(WINDOW_MS / 1000),
        "Cache-Control": "private, no-store",
      },
    }
  );
}
