import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

// HMAC-SHA256 request signing for the cashier panel (panel.kalanaraspa.com).
// The panel signs  "<timestamp>\n<METHOD>\n<path+query>\n<sha256(rawBody) hex>"
// with its key secret and sends:
//   X-Panel-Key-Id     which key from PANEL_API_KEYS
//   X-Panel-Timestamp  unix seconds; more than 60 s off is rejected
//   X-Panel-Signature  lowercase hex HMAC
// See docs/panel-api.md for the worker side.

export const PANEL_MAX_SKEW_SECONDS = 60;

// full     reads and cashier writes on every member
// admin    everything full can do, plus voids and corrections (admin actions)
// staging  reads; writes and admin actions only on the PANEL_STAGING_TEST_HP member
export const PANEL_SCOPES = ["full", "admin", "staging"] as const;
export type PanelScope = (typeof PANEL_SCOPES)[number];

export interface PanelKey {
  id: string;
  secret: string;
  scope: PanelScope;
}

const keyListSchema = z
  .array(
    z.object({
      id: z.string().regex(/^[A-Za-z0-9_.-]{1,40}$/),
      secret: z.string().min(32),
      scope: z.enum(PANEL_SCOPES),
    })
  )
  .min(1);

/** PANEL_API_KEYS as JSON [{id, secret, scope}]; null when unset or malformed. */
export function loadPanelKeys(raw: string | undefined = process.env.PANEL_API_KEYS): PanelKey[] | null {
  if (!raw?.trim()) return null;
  try {
    const parsed = keyListSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return null;
    const ids = new Set(parsed.data.map((key) => key.id));
    return ids.size === parsed.data.length ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Admin authority comes only from the signing key, never from the request
 * body. A staging key may run admin actions because every staging write is
 * already confined to the test member.
 */
export function keyGrantsAdmin(key: PanelKey): boolean {
  return key.scope === "admin" || key.scope === "staging";
}

export function sha256Hex(body: string): string {
  return createHash("sha256").update(body, "utf8").digest("hex");
}

export function panelSigningString(input: {
  timestamp: string;
  method: string;
  path: string;
  rawBody: string;
}): string {
  return [input.timestamp, input.method.toUpperCase(), input.path, sha256Hex(input.rawBody)].join("\n");
}

function safeEqualHex(provided: string, expected: string): boolean {
  const providedBuffer = Buffer.from(provided, "utf8");
  const expectedBuffer = Buffer.from(expected, "utf8");
  if (providedBuffer.length !== expectedBuffer.length) return false;
  return timingSafeEqual(providedBuffer, expectedBuffer);
}

/** The matching key when the request is signed correctly and on time, else null. */
export function verifyPanelSignature(input: {
  keys: PanelKey[];
  keyId: string | null;
  timestamp: string | null;
  signature: string | null;
  method: string;
  path: string;
  rawBody: string;
  nowSeconds?: number;
}): PanelKey | null {
  const { keyId, timestamp, signature } = input;
  if (!keyId || !timestamp || !signature) return null;
  if (!/^\d{1,12}$/.test(timestamp) || !/^[0-9a-f]{64}$/i.test(signature)) return null;

  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - Number(timestamp)) > PANEL_MAX_SKEW_SECONDS) return null;

  const key = input.keys.find((candidate) => candidate.id === keyId);
  if (!key) return null;

  const expected = createHmac("sha256", key.secret)
    .update(panelSigningString({ timestamp, method: input.method, path: input.path, rawBody: input.rawBody }), "utf8")
    .digest("hex");
  return safeEqualHex(signature.toLowerCase(), expected) ? key : null;
}
