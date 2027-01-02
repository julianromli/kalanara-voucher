import { REASON_MAX_LENGTH } from "@/lib/vouchers/admin";

// Postgres accepts any 8-4-4-4-12 hex id, including seeded ones.
const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isRecordId(value: unknown): value is string {
  return typeof value === "string" && ID_PATTERN.test(value);
}

/**
 * An optional free-text reason. `ok: false` when it is not text or is longer
 * than the database accepts.
 */
export function parseReason(value: unknown): { ok: true; reason: string | null } | { ok: false } {
  if (value === undefined || value === null) return { ok: true, reason: null };
  if (typeof value !== "string") return { ok: false };
  const reason = value.trim();
  if (Array.from(reason).length > REASON_MAX_LENGTH) return { ok: false };
  return { ok: true, reason: reason || null };
}

export const REASON_TOO_LONG_MESSAGE = `Alasan maksimal ${REASON_MAX_LENGTH} karakter.`;
