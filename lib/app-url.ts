// The app's public origin, without a trailing slash. NEXT_PUBLIC_APP_URL is
// inlined at build time, so these also work in client components.

export function tryAppUrl(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim();
  return raw ? raw.replace(/\/+$/, "") : "";
}

export function appUrl(): string {
  const url = tryAppUrl();
  if (!url) {
    throw new Error("Missing required environment variable: NEXT_PUBLIC_APP_URL");
  }
  return url;
}
