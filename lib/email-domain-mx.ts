import "server-only";

import { Resolver } from "node:dns/promises";
import { canonicalEmailAddress } from "@/lib/email-address";

/**
 * Can this email domain receive mail? A domain with no MX record, a null MX
 * (RFC 7505, "0 ."), or that does not exist at all (test.com, example.com,
 * asdfqwer123.com) cannot, so an address there is a typo or made up.
 *
 * Only a definite DNS answer refuses an address. Timeouts and server
 * failures return "unknown" and the checkout goes ahead, so a DNS hiccup
 * never blocks a real buyer.
 */
export type EmailDomainStatus = "ok" | "no-mail" | "unknown";

const LOOKUP_TIMEOUT_MS = 3_000;
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 2_000;

// Big inboxes are known to take mail: no lookup needed.
const KNOWN_MAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.id",
  "ymail.com",
  "hotmail.com",
  "outlook.com",
  "outlook.co.id",
  "live.com",
  "icloud.com",
  "me.com",
  "proton.me",
  "protonmail.com",
]);

// Answers that prove the domain has no mail server.
const NO_MAIL_CODES = new Set(["ENOTFOUND", "ENODATA"]);

const cache = new Map<string, { status: Exclude<EmailDomainStatus, "unknown">; expiresAt: number }>();

function remember(domain: string, status: Exclude<EmailDomainStatus, "unknown">) {
  if (cache.size >= CACHE_MAX_ENTRIES) {
    // Map keeps insertion order: drop the oldest entry.
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(domain, { status, expiresAt: Date.now() + CACHE_TTL_MS });
}

async function lookupMx(domain: string): Promise<EmailDomainStatus> {
  const resolver = new Resolver({ timeout: LOOKUP_TIMEOUT_MS, tries: 1 });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), LOOKUP_TIMEOUT_MS);
  });

  try {
    const records = await Promise.race([resolver.resolveMx(domain), timeout]);
    if (records === "timeout") {
      resolver.cancel();
      return "unknown";
    }
    // A null MX has an empty exchange ("." in zone files).
    const mailHosts = records.filter((record) => {
      const exchange = record.exchange.trim();
      return exchange !== "" && exchange !== ".";
    });
    return mailHosts.length > 0 ? "ok" : "no-mail";
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code && NO_MAIL_CODES.has(code)) return "no-mail";
    console.warn("[Email MX] Lookup failed, allowing the address:", domain, code);
    return "unknown";
  } finally {
    clearTimeout(timer);
  }
}

export async function getEmailDomainStatus(email: string): Promise<EmailDomainStatus> {
  const canonical = canonicalEmailAddress(email);
  const domain = canonical.slice(canonical.lastIndexOf("@") + 1).replace(/\.$/, "");
  if (!domain || !canonical.includes("@")) return "unknown";
  if (KNOWN_MAIL_DOMAINS.has(domain)) return "ok";

  const cached = cache.get(domain);
  if (cached && cached.expiresAt > Date.now()) return cached.status;

  const status = await lookupMx(domain);
  if (status !== "unknown") remember(domain, status);
  return status;
}

/** Test hook: forget cached answers. */
export function clearEmailDomainCache() {
  cache.clear();
}
