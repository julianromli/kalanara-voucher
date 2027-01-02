import type { Service } from "@/lib/types";

/**
 * Display helpers for the storefront catalog.
 *
 * Prices, promotions and bundle contents come from the catalog data. The text
 * parsing below is a fallback for services that carry no catalog data, and it
 * keeps leftover "Harga normal" and "2x ..." lines out of the description.
 */

const LIST_PRICE_LINE =
  /^\s*harga\s+normal\s*:?\s*rp\.?\s*([\d.,]+?)(?:,-|,00)?\s*(?:\r?\n|$)/i;

/** "Hemat : Rp 28.000,-": the card already shows the savings it computed. */
const SAVINGS_LINE = /^hemat\s*:?\s*rp\.?\s*[\d.,]+(?:,?-)?$/i;

export interface ServiceDescriptionParts {
  /** The "harga normal" amount, when it is higher than the selling price. */
  listPrice: number | null;
  /** The description without the list-price line, whitespace tidied. */
  body: string;
}

function parseRupiah(value: string): number | null {
  const digits = value.replace(/[.,]/g, "");
  if (!/^\d+$/.test(digits)) {
    return null;
  }

  const amount = Number(digits);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function splitLines(description: string | null | undefined, price: number) {
  const raw = description ?? "";
  const match = raw.match(LIST_PRICE_LINE);
  const listPrice = match ? parseRupiah(match[1]) : null;
  const rest = match ? raw.slice(match[0].length) : raw;
  const lines = rest
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !(match && SAVINGS_LINE.test(line)));

  return {
    listPrice: listPrice !== null && listPrice > price ? listPrice : null,
    lines,
  };
}

export function splitServiceDescription(
  description: string | null | undefined,
  price: number
): ServiceDescriptionParts {
  const { listPrice, lines } = splitLines(description, price);
  return { listPrice, body: lines.join(" · ") };
}

const BUNDLE_CATEGORY = /bundle/i;

export function isBundleService(service: Service): boolean {
  if (service.kind) return service.kind === "bundle";
  const category = service.category;
  return Boolean(category) && (BUNDLE_CATEGORY.test(category.slug) || BUNDLE_CATEGORY.test(category.name));
}

export interface Savings {
  amount: number;
  percent: number;
}

export interface BundleLine {
  name: string;
  quantity: number;
  duration: number | null;
  /** Extra detail written after the treatment in the description. */
  detail: string | null;
}

export interface ServiceDisplay {
  /** Price shown struck through, only when above the selling price. */
  listPrice: number | null;
  savings: Savings | null;
  body: string;
  promotionName: string | null;
  /** Category and location, without repeating the same text. */
  meta: string[];
  sessionCount: number | null;
  contents: BundleLine[];
}

/** "1x Deep Sleep 120 menit (Footbath, Body Massage)" */
const CONTENT_LINE = /^\d{1,2}\s*x\s+(?:voucher\s+)?([^(@]+?)\s*(?:\d{2,3}\s*menit)?\s*(?:@[^(]*)?(?:\((.*)\))?\s*$/i;

const nameKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ");

function bundleContents(service: Service, lines: string[]) {
  const contents: BundleLine[] = [];
  for (const component of service.components ?? []) {
    const same = contents.find(
      (line) => nameKey(line.name) === nameKey(component.name) && line.duration === component.duration
    );
    if (same) same.quantity += component.quantity;
    else contents.push({ ...component, detail: null });
  }
  if (contents.length === 0) return { contents, lines };

  // Lines that only repeat the structured contents are folded into them.
  const rest = lines.filter((line) => {
    const match = line.match(CONTENT_LINE);
    const target = match && contents.find((c) => nameKey(c.name) === nameKey(match[1]));
    if (!match || !target) return true;
    const detail = match[2]?.trim();
    if (detail && !target.detail) target.detail = detail;
    return false;
  });
  if (rest.length === lines.length) return { contents, lines };
  return { contents, lines: rest.map((line) => line.replace(/:$/, "")) };
}

export function formatBundleLine(line: Pick<BundleLine, "name" | "quantity">): string {
  return `${line.quantity}x ${line.name}`;
}

export function describeService(service: Service): ServiceDisplay {
  const parsed = splitLines(service.description, service.price);
  const reference = service.kind ? service.compareAtPrice ?? null : parsed.listPrice;
  const listPrice = reference !== null && reference > service.price ? reference : null;
  const isBundle = isBundleService(service);
  const { contents, lines } = isBundle
    ? bundleContents(service, parsed.lines)
    : { contents: [], lines: parsed.lines };

  const meta: string[] = [];
  for (const value of [service.category?.name, service.location]) {
    const label = value?.trim();
    if (label && !meta.some((m) => nameKey(m) === nameKey(label))) meta.push(label);
  }

  const sessionCount =
    service.sessionCount ?? contents.reduce((sum, line) => sum + line.quantity, 0);

  return {
    listPrice,
    savings: listPrice
      ? {
          amount: listPrice - service.price,
          percent: Math.round(((listPrice - service.price) / listPrice) * 100),
        }
      : null,
    body: lines.join(" · "),
    promotionName: service.promotion?.name ?? null,
    meta,
    sessionCount: isBundle && sessionCount > 1 ? sessionCount : null,
    contents,
  };
}

/** A service's own promotion decides its countdown; otherwise the site-wide one. */
export function serviceCountdownEnd(service: Service, siteEndAt?: string | null): string | null {
  return service.promotion?.endsAt ?? siteEndAt ?? null;
}

/**
 * Package names often repeat the duration, e.g. "Me Time (90 menit)", which the
 * card already shows in its meta line. Drop the suffix only when it matches.
 */
export function displayServiceName(name: string, duration: number): string {
  const suffix = new RegExp(`\\s*\\(\\s*${duration}\\s*menit\\s*\\)\\s*$`, "i");
  const trimmed = name.replace(suffix, "").trim();
  return trimmed || name;
}

/** Two-letter initials from a display name, e.g. "Arika R." -> "AR". */
export function initialsFromName(name: string): string {
  const letters = name
    .split(/\s+/)
    .map((part) => part.replace(/[^\p{L}]/gu, ""))
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase());

  return letters.slice(0, 2).join("") || "?";
}
