import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";
import {
  VOUCHER_PDF_SERVER_ASSETS,
  VOUCHER_PDF_SERVER_ROUTES,
} from "./lib/voucher-pdf-assets";
import { SECURITY_HEADERS } from "./lib/security-headers";

const voucherPdfTraceFiles = VOUCHER_PDF_SERVER_ASSETS.map(
  (assetPath) => `./public${assetPath}`
);

const nextConfig: NextConfig = {
  cacheComponents: true,
  poweredByHeader: false,
  experimental: {
    // Vercel restores .next/cache between builds. With Turbopack's persistent
    // build cache on, production shipped the PREVIOUS deploy's globals.css
    // (the landing roles and .btn-light were one build late). Compile CSS fresh.
    turbopackFileSystemCacheForBuild: false,
  },
  async headers() {
    const noReferrer = [{ key: "Referrer-Policy", value: "no-referrer" }];
    // Later rules override earlier ones for the same header key, so the
    // stricter member/signup Referrer-Policy must stay after the global rule.
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      { source: "/m/:path*", headers: noReferrer },
      { source: "/daftar/:path*", headers: noReferrer },
    ];
  },
  outputFileTracingIncludes: Object.fromEntries(
    VOUCHER_PDF_SERVER_ROUTES.map((route) => [route, voucherPdfTraceFiles])
  ),
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "kginxwtmcdvqbnwmlctw.supabase.co",
        pathname: "/storage/v1/object/**",
      },
      {
        protocol: "https",
        hostname: "**.ufs.sh",
        pathname: "/f/**",
      },
      {
        protocol: "https",
        hostname: "utfs.io",
        pathname: "/f/**",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
        pathname: "/**",
      },
    ],
  },
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  telemetry: false,
});
