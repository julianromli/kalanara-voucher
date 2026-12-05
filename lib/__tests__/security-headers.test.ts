import { describe, expect, test } from "vitest";
import nextConfig from "@/next.config";

type HeaderRule = {
  source: string;
  headers: Array<{ key: string; value: string }>;
};

async function headersFor(path: string) {
  const rules = ((await nextConfig.headers?.()) ?? []) as HeaderRule[];
  const resolved = new Map<string, string>();
  for (const rule of rules) {
    const prefix = rule.source.replace("/:path*", "");
    if (rule.source === "/:path*" || path === prefix || path.startsWith(`${prefix}/`)) {
      for (const header of rule.headers) {
        resolved.set(header.key.toLowerCase(), header.value);
      }
    }
  }
  return resolved;
}

describe("app-wide security headers", () => {
  test.each(["/", "/checkout/success", "/admin", "/api/scalev/webhook", "/verify"])(
    "%s gets the baseline hardening headers",
    async (path) => {
      const headers = await headersFor(path);

      expect(headers.get("strict-transport-security")).toBe(
        "max-age=63072000; includeSubDomains"
      );
      expect(headers.get("x-frame-options")).toBe("DENY");
      expect(headers.get("x-content-type-options")).toBe("nosniff");
      expect(headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
      expect(headers.get("permissions-policy")).toContain("camera=(self)");
      expect(headers.get("permissions-policy")).toContain("microphone=()");
      expect(headers.get("permissions-policy")).toContain("geolocation=()");
    }
  );

  test("ships CSP in report-only mode with frame-ancestors locked down", async () => {
    const headers = await headersFor("/");

    expect(headers.has("content-security-policy")).toBe(false);
    const csp = headers.get("content-security-policy-report-only") ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("https://connect.facebook.net");
  });

  test("member and signup pages keep the stricter no-referrer policy", async () => {
    expect((await headersFor("/m/abc")).get("referrer-policy")).toBe("no-referrer");
    expect((await headersFor("/daftar/xyz")).get("referrer-policy")).toBe("no-referrer");
  });

  test("does not advertise the framework", () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});
