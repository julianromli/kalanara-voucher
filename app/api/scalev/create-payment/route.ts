import { NextRequest, NextResponse } from "next/server";
import { createScalevCheckout } from "@/lib/payment/checkout-service";
import {
  getOrderStatusCookieName,
  ORDER_STATUS_SESSION_TTL_SECONDS,
  scheduleExpiredOrderStatusSessionCleanup,
} from "@/lib/payment/order-status-sessions";
import type { ScalevCreatePaymentResponse } from "@/lib/scalev/types";
import {
  publicRateLimiters,
  rejectIfRateLimited,
} from "@/lib/public-rate-limits";
import { getClientIp } from "@/lib/rate-limit";
import {
  TURNSTILE_CHECKOUT_ACTION,
  verifyTurnstileToken,
} from "@/lib/turnstile";

const BOT_CHECK_FAILED_MESSAGE =
  "Verifikasi keamanan gagal. Muat ulang halaman, lalu coba lagi.";

function splitTurnstileToken(parsed: unknown) {
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { turnstileToken: undefined, checkoutBody: parsed };
  }
  const { turnstileToken, ...checkoutBody } = parsed as Record<string, unknown>;
  return { turnstileToken, checkoutBody };
}

export async function POST(
  request: NextRequest
): Promise<NextResponse<ScalevCreatePaymentResponse>> {
  const limited = rejectIfRateLimited(publicRateLimiters.createPayment, request);
  if (limited) {
    return limited as NextResponse<ScalevCreatePaymentResponse>;
  }

  const parsed: unknown = await request.json().catch(() => null);
  // The token is for this route only; the checkout service gets the rest.
  const { turnstileToken, checkoutBody } = splitTurnstileToken(parsed);

  // Before the checkout service, so a bot never creates a Scalev order.
  const botCheck = await verifyTurnstileToken(turnstileToken, {
    remoteIp: getClientIp(request),
    expectedAction: TURNSTILE_CHECKOUT_ACTION,
  });
  if (!botCheck.ok) {
    return NextResponse.json(
      {
        success: false,
        error: BOT_CHECK_FAILED_MESSAGE,
        errorCode: "BOT_CHECK_FAILED",
      },
      { status: 403, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  const result = await createScalevCheckout(checkoutBody);

  if (!result.success) {
    return NextResponse.json(result.body, { status: result.status });
  }

  const response = NextResponse.json(result.body, {
    headers: { "Cache-Control": "private, no-store" },
  });
  response.cookies.set(
    getOrderStatusCookieName(result.statusSession.id),
    result.statusSession.rawToken,
    {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: ORDER_STATUS_SESSION_TTL_SECONDS,
    }
  );
  scheduleExpiredOrderStatusSessionCleanup();

  return response;
}
