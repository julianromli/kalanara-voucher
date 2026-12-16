/**
 * Refreshes lib/disposable-email/domains.json from the community list at
 * https://github.com/disposable-email-domains/disposable-email-domains (CC0).
 *
 * Run: bun scripts/update-disposable-email-domains.ts
 *
 * The list is committed so builds never need the network. Major inbox
 * providers are never written, even if one lands on the upstream list by
 * mistake, because blocking one would stop real buyers at checkout.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const BASE =
  "https://raw.githubusercontent.com/disposable-email-domains/disposable-email-domains/main";
const OUTPUT = join(import.meta.dirname, "../lib/disposable-email/domains.json");

async function fetchList(file: string): Promise<string[]> {
  const response = await fetch(`${BASE}/${file}`);
  if (!response.ok) {
    throw new Error(`${file}: HTTP ${response.status}`);
  }
  const text = await response.text();
  return text
    .split("\n")
    .map((line) => line.trim().toLowerCase())
    .filter((line) => line && !line.startsWith("#"));
}

const NEVER_BLOCK = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.id",
  "ymail.com",
  "hotmail.com",
  "outlook.com",
  "live.com",
  "icloud.com",
  "me.com",
  "proton.me",
  "protonmail.com",
]);

const blocklist = await fetchList("disposable_email_blocklist.conf");
const domains = [...new Set(blocklist)].filter((domain) => !NEVER_BLOCK.has(domain)).sort();

if (domains.length < 1000) {
  throw new Error(`Only ${domains.length} domains downloaded; refusing to overwrite.`);
}

writeFileSync(OUTPUT, `${JSON.stringify(domains, null, 0).replaceAll('","', '",\n"')}\n`);
console.log(`Wrote ${domains.length} domains to ${OUTPUT}`);
