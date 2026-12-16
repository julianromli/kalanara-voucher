import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { verifyTurnstileToken } from "@/lib/turnstile";

const options = { remoteIp: "203.0.113.7", expectedAction: "checkout" };

function siteverify(body: Record<string, unknown>, ok = true) {
  return vi.fn().mockResolvedValue({ ok, status: ok ? 200 : 500, json: async () => body });
}

describe("verifyTurnstileToken", () => {
  beforeEach(() => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "secret-key");
    vi.stubEnv("TURNSTILE_ALLOWED_HOSTNAMES", "");
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test("passes everything when no secret is configured", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(verifyTurnstileToken(undefined, options)).resolves.toEqual({ ok: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test.each([undefined, "", 42, "x".repeat(2049)])(
    "refuses a missing or malformed token (%#) without calling Cloudflare",
    async (token) => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);

      await expect(verifyTurnstileToken(token, options)).resolves.toEqual({
        ok: false,
        reason: "missing-token",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    }
  );

  test("accepts a valid token and sends secret, token and IP", async () => {
    const fetchMock = siteverify({ success: true, action: "checkout", hostname: "voucher.kalanaraspa.com" });
    vi.stubGlobal("fetch", fetchMock);

    await expect(verifyTurnstileToken("token-1", options)).resolves.toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    const sent = new URLSearchParams(init.body);
    expect(sent.get("secret")).toBe("secret-key");
    expect(sent.get("response")).toBe("token-1");
    expect(sent.get("remoteip")).toBe("203.0.113.7");
  });

  test("refuses a token Cloudflare rejects (expired or reused)", async () => {
    vi.stubGlobal(
      "fetch",
      siteverify({ success: false, "error-codes": ["timeout-or-duplicate"] })
    );

    await expect(verifyTurnstileToken("token-1", options)).resolves.toEqual({
      ok: false,
      reason: "rejected",
    });
  });

  test("refuses a token issued for another action", async () => {
    vi.stubGlobal("fetch", siteverify({ success: true, action: "login" }));

    await expect(verifyTurnstileToken("token-1", options)).resolves.toEqual({
      ok: false,
      reason: "action-mismatch",
    });
  });

  test("accepts Cloudflare's testing-key result, which carries no action", async () => {
    vi.stubGlobal(
      "fetch",
      siteverify({
        success: true,
        hostname: "example.com",
        metadata: { result_with_testing_key: true },
      })
    );

    await expect(verifyTurnstileToken("XXXX.DUMMY.TOKEN.XXXX", options)).resolves.toEqual({
      ok: true,
    });
  });

  test("checks the hostname only when an allowlist is set", async () => {
    vi.stubEnv("TURNSTILE_ALLOWED_HOSTNAMES", "voucher.kalanaraspa.com, localhost");
    vi.stubGlobal("fetch", siteverify({ success: true, action: "checkout", hostname: "evil.example" }));

    await expect(verifyTurnstileToken("token-1", options)).resolves.toEqual({
      ok: false,
      reason: "hostname-mismatch",
    });
  });

  test("fails closed when Cloudflare cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));

    await expect(verifyTurnstileToken("token-1", options)).resolves.toEqual({
      ok: false,
      reason: "unavailable",
    });
  });

  test("fails closed on a Siteverify server error", async () => {
    vi.stubGlobal("fetch", siteverify({}, false));

    await expect(verifyTurnstileToken("token-1", options)).resolves.toEqual({
      ok: false,
      reason: "unavailable",
    });
  });
});
