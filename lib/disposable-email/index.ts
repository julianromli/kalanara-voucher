import "server-only";

import { canonicalEmailAddress } from "@/lib/email-address";
import domains from "./domains.json";

/**
 * Disposable inbox domains (mailinator.com and ~11k others). The list is
 * ~200 KB, so this module is server-only and never reaches the browser.
 * Refresh it with: bun scripts/update-disposable-email-domains.ts
 */
const DISPOSABLE_DOMAINS: ReadonlySet<string> = new Set(domains);

/** True when the domain, or any parent of it, is a disposable inbox. */
export function isDisposableEmailDomain(domain: string): boolean {
  const labels = domain.trim().toLowerCase().replace(/\.$/, "").split(".");
  // Stop before the bare ending: "com" alone is never on the list.
  for (let start = 0; start < labels.length - 1; start += 1) {
    if (DISPOSABLE_DOMAINS.has(labels.slice(start).join("."))) {
      return true;
    }
  }
  return false;
}

export function isDisposableEmailAddress(email: string): boolean {
  const canonical = canonicalEmailAddress(email);
  const at = canonical.lastIndexOf("@");
  if (at <= 0 || at === canonical.length - 1) return false;
  return isDisposableEmailDomain(canonical.slice(at + 1));
}
