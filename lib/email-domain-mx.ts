import "server-only";

import { Resolver } from "node:dns/promises";
import { canonicalEmailAddress } from "@/lib/email-address";

/**
 * Can this email domain receive mail? A domain that does not exist
 * (asdfqwer123.com), publishes a null MX (RFC 7505, "0 .", example.com), or
 * has neither MX nor A/AAAA records to fall back on (test.com) cannot, so an
 * address there is a typo or made up.
 *
 * Only a definite DNS answer refuses an address. Timeouts and server
 * failures return "unknown" and the checkout goes ahead, so a DNS hiccup
 * never blocks a real buyer. A "no mail" answer also has to survive a
 * control lookup of a domain that surely has MX records: a resolver that
 * answers "no data" for everything is broken, not proof.
 */
export type EmailDomainStatus = "ok" | "no-mail" | "unknown";

const LOOKUP_TIMEOUT_MS = 3_000;
// The MX, A/AAAA and control lookups together never hold a checkout longer.
const TOTAL_TIMEOUT_MS = 5_000;
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 2_000;
const CONTROL_DOMAIN = "gmail.com";
const CONTROL_TTL_MS = 10 * 60 * 1000;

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

type DnsAnswer<T> = { records: T[] } | { code: string } | "timeout";

/** One DNS query with a hard deadline; never throws. */
async function query<T>(
  run: (resolver: Resolver) => Promise<T[]>
): Promise<DnsAnswer<T>> {
  const resolver = new Resolver({ timeout: LOOKUP_TIMEOUT_MS, tries: 1 });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), LOOKUP_TIMEOUT_MS);
  });

  try {
    const records = await Promise.race([run(resolver), timeout]);
    if (records === "timeout") {
      resolver.cancel();
      return "timeout";
    }
    return { records };
  } catch (error) {
    return { code: (error as NodeJS.ErrnoException).code ?? "UNKNOWN" };
  } finally {
    clearTimeout(timer);
  }
}

/** True for "this name has no such records"; null for an unclear answer. */
function hasNoRecords(answer: DnsAnswer<unknown>): boolean | null {
  if (answer === "timeout") return null;
  if ("records" in answer) return answer.records.length === 0;
  return NO_MAIL_CODES.has(answer.code) ? true : null;
}

async function lookupMx(domain: string): Promise<EmailDomainStatus> {
  const mx = await query((resolver) => resolver.resolveMx(domain));
  if (mx !== "timeout" && "records" in mx && mx.records.length > 0) {
    // A null MX (RFC 7505) has an empty exchange ("." in zone files): the
    // domain says outright that it takes no mail, whatever its A records.
    const mailHosts = mx.records.filter((record) => {
      const exchange = record.exchange.trim();
      return exchange !== "" && exchange !== ".";
    });
    return mailHosts.length > 0 ? "ok" : "no-mail";
  }
  if (mx !== "timeout" && "code" in mx && mx.code === "ENOTFOUND") {
    return "no-mail";
  }

  const noMx = hasNoRecords(mx);
  if (noMx === null) {
    console.warn("[Email MX] Lookup failed, allowing the address:", domain, mx);
    return "unknown";
  }

  // No MX: SMTP falls back to the domain's own A/AAAA host (RFC 5321 5.1),
  // so only a domain without those either is refused.
  const [a, aaaa] = await Promise.all([
    query((resolver) => resolver.resolve4(domain)),
    query((resolver) => resolver.resolve6(domain)),
  ]);
  const noA = hasNoRecords(a);
  const noAaaa = hasNoRecords(aaaa);
  if (noA === false || noAaaa === false) return "ok";
  if (noA && noAaaa) return "no-mail";
  console.warn("[Email MX] Address lookup failed, allowing the address:", domain);
  return "unknown";
}

// Only a failed control is remembered: a healthy one is checked again for
// every refusal, so a resolver that breaks later cannot refuse addresses on
// the strength of an old success.
let unhealthyUntil = 0;

/** Does this server's DNS find MX records for a domain that has them? */
async function resolverIsHealthy(): Promise<boolean> {
  if (unhealthyUntil > Date.now()) return false;
  const healthy = (await lookupMx(CONTROL_DOMAIN)) === "ok";
  if (!healthy) {
    console.warn("[Email MX] Control lookup failed; not refusing addresses");
    unhealthyUntil = Date.now() + CONTROL_TTL_MS;
  }
  return healthy;
}

export async function getEmailDomainStatus(email: string): Promise<EmailDomainStatus> {
  const canonical = canonicalEmailAddress(email);
  const domain = canonical.slice(canonical.lastIndexOf("@") + 1).replace(/\.$/, "");
  if (!domain || !canonical.includes("@")) return "unknown";
  if (KNOWN_MAIL_DOMAINS.has(domain)) return "ok";

  const cached = cache.get(domain);
  if (cached && cached.expiresAt > Date.now()) return cached.status;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<"unknown">((resolve) => {
    timer = setTimeout(() => resolve("unknown"), TOTAL_TIMEOUT_MS);
  });
  try {
    return await Promise.race([checkDomain(domain), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

async function checkDomain(domain: string): Promise<EmailDomainStatus> {
  const status = await lookupMx(domain);
  if (status === "no-mail" && !(await resolverIsHealthy())) return "unknown";
  if (status !== "unknown") remember(domain, status);
  return status;
}

/** Test hook: forget cached answers. */
export function clearEmailDomainCache() {
  cache.clear();
  unhealthyUntil = 0;
}
