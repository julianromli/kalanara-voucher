import "server-only";

/**
 * Cloudflare Turnstile check for public forms. The widget alone protects
 * nothing (a bot can post any string), so every token is confirmed here with
 * Siteverify. Tokens last 300 seconds and pass only once.
 *
 * Off until TURNSTILE_SECRET_KEY is set, so a deploy without keys keeps
 * checkout open. Set NEXT_PUBLIC_TURNSTILE_SITE_KEY at the same time, or the
 * page sends no token and every checkout is refused.
 */

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TOKEN_MAX_LENGTH = 2048;
const VERIFY_TIMEOUT_MS = 10_000;

/** Must match the `action` the checkout widget renders with. */
export const TURNSTILE_CHECKOUT_ACTION = "checkout";

export type TurnstileFailure =
  | "missing-token"
  | "rejected"
  | "action-mismatch"
  | "hostname-mismatch"
  | "unavailable";

export type TurnstileResult = { ok: true } | { ok: false; reason: TurnstileFailure };

interface SiteverifyResponse {
  success?: boolean;
  action?: string;
  hostname?: string;
  "error-codes"?: string[];
  metadata?: { result_with_testing_key?: boolean };
}

export function isTurnstileEnabled(): boolean {
  return Boolean(process.env.TURNSTILE_SECRET_KEY?.trim());
}

function allowedHostnames(): Set<string> {
  return new Set(
    (process.env.TURNSTILE_ALLOWED_HOSTNAMES ?? "")
      .split(",")
      .map((hostname) => hostname.trim().toLowerCase())
      .filter(Boolean)
  );
}

export async function verifyTurnstileToken(
  token: unknown,
  options: { remoteIp?: string; expectedAction: string }
): Promise<TurnstileResult> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) return { ok: true };

  if (typeof token !== "string" || !token || token.length > TOKEN_MAX_LENGTH) {
    return { ok: false, reason: "missing-token" };
  }

  const body = new URLSearchParams({ secret, response: token });
  if (options.remoteIp && options.remoteIp !== "unknown") {
    body.set("remoteip", options.remoteIp);
  }

  let result: SiteverifyResponse;
  try {
    const response = await fetch(SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`siteverify HTTP ${response.status}`);
    result = (await response.json()) as SiteverifyResponse;
  } catch (error) {
    // Fail closed: an unverified request is treated like a bot.
    console.error("[Turnstile] Siteverify unavailable:", error);
    return { ok: false, reason: "unavailable" };
  }

  if (!result.success) {
    console.warn("[Turnstile] Token rejected:", result["error-codes"]);
    return { ok: false, reason: "rejected" };
  }
  // Cloudflare's testing secret passes any token and reports no action or
  // real hostname, so those checks only apply to real keys.
  if (result.metadata?.result_with_testing_key) return { ok: true };

  if (result.action !== options.expectedAction) {
    console.warn("[Turnstile] Action mismatch:", result.action);
    return { ok: false, reason: "action-mismatch" };
  }
  const hostnames = allowedHostnames();
  if (hostnames.size > 0 && !hostnames.has((result.hostname ?? "").toLowerCase())) {
    console.warn("[Turnstile] Hostname mismatch:", result.hostname);
    return { ok: false, reason: "hostname-mismatch" };
  }
  return { ok: true };
}
