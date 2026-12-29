/**
 * Display helpers for service copy that admins type into one free-text field.
 *
 * Package descriptions often start with a "Harga normal : Rp 250.000,-" line,
 * which leaked onto the landing page as raw text. The price belongs in the
 * price row, so it is lifted out here and shown only when it is a real
 * discount (higher than the selling price).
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

export function splitServiceDescription(
  description: string | null | undefined,
  price: number
): ServiceDescriptionParts {
  const raw = description ?? "";
  const match = raw.match(LIST_PRICE_LINE);
  const listPrice = match ? parseRupiah(match[1]) : null;
  const rest = match ? raw.slice(match[0].length) : raw;
  const body = rest
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !(match && SAVINGS_LINE.test(line)))
    .join(" · ");

  return {
    listPrice: listPrice !== null && listPrice > price ? listPrice : null,
    body,
  };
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
