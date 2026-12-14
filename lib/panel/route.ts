import "server-only";

import { z } from "zod";
import { createRateLimiter, getClientIp } from "@/lib/rate-limit";
import { loadPanelKeys, sha256Hex, verifyPanelSignature, type PanelKey } from "@/lib/panel/auth";
import { panelErrorBody, PANEL_ERRORS, type PanelErrorCode } from "@/lib/panel/errors";

// Wrapper for every /api/panel/* route handler: body cap, signature check,
// rate limit, Idempotency-Key replay, actor parsing, audit log and the
// {ok, data} / {ok:false, code, message} response shape.

export const PANEL_MAX_BODY_BYTES = 32 * 1024;
const IDEMPOTENCY_TTL_MS = 10 * 60 * 1000;
const IDEMPOTENCY_MAX_ENTRIES = 2_000;
const ADMIN_ROLES = new Set(["owner", "admin"]);

// Backstops only: on Vercel each instance has its own memory. The real limit
// is the Vercel Firewall rule documented in docs/panel-api.md.
const perKeyLimiter = createRateLimiter({ limit: 120, windowMs: 60_000 });
const perIpLimiter = createRateLimiter({ limit: 300, windowMs: 60_000 });

interface StoredResponse {
  requestHash: string;
  status: number;
  body: string;
  expiresAt: number;
}

const idempotencyCache = new Map<string, StoredResponse>();

export interface PanelActor {
  name: string;
  role: string;
  isAdmin: boolean;
}

export interface PanelContext {
  key: PanelKey;
  /** The cashier from the signed body. Set on writes; null on reads. */
  actor: PanelActor | null;
  /** PANEL_ACTOR_ID: the uuid written to the *_by columns. Set on writes. */
  actorId: string;
  body: unknown;
  params: Record<string, string>;
}

export interface PanelAudit {
  target?: string | null;
  details?: Record<string, unknown>;
}

export type PanelOutcome =
  | { ok: true; data: unknown; audit?: PanelAudit }
  | { ok: false; code: PanelErrorCode; data?: unknown; audit?: PanelAudit };

export function panelOk(data: unknown, audit?: PanelAudit): PanelOutcome {
  return { ok: true, data, audit };
}

export function panelFail(code: PanelErrorCode, data?: unknown, audit?: PanelAudit): PanelOutcome {
  return { ok: false, code, data, audit };
}

/** Thrown by handlers for a failed database call; becomes a generic 500. */
export class PanelDbError extends Error {
  constructor(readonly dbCode: string | undefined) {
    super("panel database call failed");
    this.name = "PanelDbError";
  }
}

export function throwDbError(error: { code?: string } | null | undefined): never {
  throw new PanelDbError(error?.code);
}

const actorSchema = z.object({
  name: z.string().trim().min(1).max(60),
  role: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z_]{1,20}$/),
});

const idempotencyKeySchema = z.string().regex(/^[A-Za-z0-9_.:-]{1,120}$/);
const actorIdSchema = z.guid();

function respond(status: number, body: unknown, headers?: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  });
}

function fail(code: PanelErrorCode) {
  return respond(PANEL_ERRORS[code].status, panelErrorBody(code));
}

/** "…890": the only part of a phone that may reach a log. */
export function maskPhoneTail(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 3 ? `…${digits.slice(-3)}` : null;
}

function writeAudit(
  action: string,
  key: PanelKey,
  actor: PanelActor | null,
  actorId: string | null,
  result: string,
  audit: PanelAudit | undefined
) {
  console.info(
    "[Admin Audit]",
    JSON.stringify({
      actorId,
      actorEmail: actor ? `panel:${actor.name}` : `panel:${key.id}`,
      actorRole: actor ? `panel:${actor.role}` : null,
      action,
      target: audit?.target ?? undefined,
      details: { keyId: key.id, scope: key.scope, result, ...audit?.details },
    })
  );
}

function pruneIdempotencyCache(now: number) {
  for (const [cacheKey, entry] of idempotencyCache) {
    if (entry.expiresAt < now) idempotencyCache.delete(cacheKey);
  }
  for (const cacheKey of idempotencyCache.keys()) {
    if (idempotencyCache.size < IDEMPOTENCY_MAX_ENTRIES) break;
    idempotencyCache.delete(cacheKey);
  }
}

type RouteContext = { params: Promise<Record<string, string>> };

export function panelRoute(
  config: { action: string; write: boolean },
  handler: (context: PanelContext) => Promise<PanelOutcome>
) {
  return async (request: Request, routeContext?: RouteContext): Promise<Response> => {
    const declaredLength = Number(request.headers.get("content-length") ?? "0");
    if (declaredLength > PANEL_MAX_BODY_BYTES) return fail("payload_too_large");
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.byteLength > PANEL_MAX_BODY_BYTES) return fail("payload_too_large");
    const rawBody = new TextDecoder().decode(bytes);

    const keys = loadPanelKeys();
    if (!keys) {
      console.error("[Panel API] PANEL_API_KEYS is missing or malformed");
      return fail("service_unavailable");
    }

    if (!perIpLimiter(getClientIp(request))) return fail("rate_limited");

    const url = new URL(request.url);
    const path = url.pathname + url.search;
    const key = verifyPanelSignature({
      keys,
      keyId: request.headers.get("x-panel-key-id"),
      timestamp: request.headers.get("x-panel-timestamp"),
      signature: request.headers.get("x-panel-signature"),
      method: request.method,
      path,
      rawBody,
    });
    if (!key) return fail("unauthorized");

    if (!perKeyLimiter(key.id)) return fail("rate_limited");

    let body: unknown = null;
    if (rawBody.trim()) {
      try {
        body = JSON.parse(rawBody);
      } catch {
        return fail("invalid_request");
      }
    }

    let actor: PanelActor | null = null;
    let actorId = "";
    let cacheKey: string | null = null;
    let requestHash = "";

    if (config.write) {
      const configuredActorId = actorIdSchema.safeParse(process.env.PANEL_ACTOR_ID ?? "");
      if (!configuredActorId.success) {
        console.error("[Panel API] PANEL_ACTOR_ID is missing or not a uuid");
        return fail("service_unavailable");
      }
      actorId = configuredActorId.data;

      const idempotencyKey = idempotencyKeySchema.safeParse(request.headers.get("idempotency-key") ?? "");
      if (!idempotencyKey.success) return fail("idempotency_key_required");

      const now = Date.now();
      cacheKey = `${key.id}:${idempotencyKey.data}`;
      requestHash = sha256Hex(`${request.method}\n${path}\n${rawBody}`);
      const stored = idempotencyCache.get(cacheKey);
      if (stored && stored.expiresAt >= now) {
        if (stored.requestHash !== requestHash) return fail("idempotency_key_reused");
        return new Response(stored.body, {
          status: stored.status,
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
            "Idempotent-Replayed": "true",
          },
        });
      }

      const parsedActor = actorSchema.safeParse(
        body && typeof body === "object" ? (body as Record<string, unknown>).actor : undefined
      );
      if (!parsedActor.success) return fail("invalid_request");
      actor = { ...parsedActor.data, isAdmin: ADMIN_ROLES.has(parsedActor.data.role) };
    }

    const params = routeContext ? await routeContext.params : {};

    let outcome: PanelOutcome;
    try {
      outcome = await handler({ key, actor, actorId, body, params });
    } catch (error) {
      console.error(
        "[Panel API] handler failed",
        JSON.stringify({
          action: config.action,
          keyId: key.id,
          error: error instanceof PanelDbError ? `db:${error.dbCode ?? "unknown"}` : error instanceof Error ? error.name : "unknown",
        })
      );
      outcome = panelFail("server_error");
    }

    const status = outcome.ok ? 200 : PANEL_ERRORS[outcome.code].status;
    const responseBody = outcome.ok
      ? { ok: true, data: outcome.data }
      : panelErrorBody(outcome.code, outcome.data);

    if (config.write || outcome.audit) {
      writeAudit(config.action, key, actor, actorId || null, outcome.ok ? "ok" : outcome.code, outcome.audit);
    }

    const serialized = JSON.stringify(responseBody);
    if (cacheKey && status < 500) {
      const now = Date.now();
      if (idempotencyCache.size >= IDEMPOTENCY_MAX_ENTRIES) pruneIdempotencyCache(now);
      idempotencyCache.set(cacheKey, {
        requestHash,
        status,
        body: serialized,
        expiresAt: now + IDEMPOTENCY_TTL_MS,
      });
    }

    return new Response(serialized, {
      status,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  };
}
