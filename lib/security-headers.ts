/**
 * App-wide security headers, applied from next.config.ts.
 *
 * CSP ships as Report-Only first: browsers log violations to the console but
 * block nothing. Promote it to Content-Security-Policy only after checking
 * checkout, admin (QR camera, uploads), and the Meta Pixel pages for reports.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  // Next.js inline bootstrap scripts, the Meta Pixel loader, and Turnstile.
  "script-src 'self' 'unsafe-inline' https://connect.facebook.net https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  [
    "connect-src 'self'",
    "https://*.supabase.co",
    "wss://*.supabase.co",
    "https://*.ingest.sentry.io",
    "https://*.ingest.us.sentry.io",
    "https://*.ingest.de.sentry.io",
    "https://www.facebook.com",
    "https://connect.facebook.net",
    "https://*.uploadthing.com",
    "https://*.ufs.sh",
    "https://utfs.io",
    "https://api.emailjs.com",
    "https://challenges.cloudflare.com",
  ].join(" "),
  // Turnstile renders its challenge in an iframe.
  "frame-src 'self' https://challenges.cloudflare.com",
  "worker-src 'self' blob:",
].join("; ");

export const SECURITY_HEADERS: Array<{ key: string; value: string }> = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    // camera stays on for the admin QR scanner.
    value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
  },
  { key: "Content-Security-Policy-Report-Only", value: contentSecurityPolicy },
];
