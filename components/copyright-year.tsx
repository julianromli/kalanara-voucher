"use client";

// The only client bit of the footer: under cacheComponents a server-side
// `new Date()` would need its own cache boundary, so the year renders here.
export function CopyrightYear() {
  return <span suppressHydrationWarning>{new Date().getFullYear()}</span>;
}
