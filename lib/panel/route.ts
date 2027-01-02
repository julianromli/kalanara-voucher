import "server-only";

import { z } from "zod";
import { createRateLimiter, getClientIp } from "@/lib/rate-limit";
import { keyGrantsAdmin, loadPanelKeys, sha256Hex, verifyPanelSignature, type PanelKey } from "@/lib/panel/auth";
import { panelErrorBody, PANEL_ERRORS, type PanelErrorCode } from "@/lib/panel/errors";
import { getAdminClient } from "@/lib/supabase/admin";

// Wrapper for every /api/panel/* route handler: streamed body cap, signature
// check, rate limit, Idempotency-Key replay (with an in-flight reservation so
// concurrent retries run once), actor parsing, one audit line per
// authenticated request, and the {ok, data} / {ok:false, code, message}
// response shape.

export const PANEL_MAX_BODY_BYTES = 32 * 1024;
/** How long a write's answer is replayed for the same Idempotency-Key. */
export const PANEL_IDEMPOTENCY_TTL_MS = 10 * 60 * 1000;
const IDEMPOTENCY_MAX_ENTRIES = 2_000;

// Backstops only: on Vercel each instance has its own memory. The real limit
// is the Vercel Firewall rule documented in docs/panel-api.md.
const perKeyLimiter = createRateLimiter({ limit: 120, windowMs: 60_000 });
const perIpLimiter = createRateLimiter({ limit: 300, windowMs: 60_000 });

interface StoredResponse {
  status: number;
  body: string;
}

interface CachedResponse extends StoredResponse {
  requestHash: string;
  expiresAt: number;
}

const idempotencyCache = new Map<string, CachedResponse>();
const inFlight = new Map<string, { requestHash: string; response: Promise<StoredResponse> }>();

/** The cashier named in a write body. Recorded as the author; it grants nothing. */
export interface PanelActor {
  name: string;
  role: string;
}

export interface PanelContext {
  key: PanelKey;
  /** True only for an admin-scoped (or staging) key. Never read from the body. */
  isAdmin: boolean;
  /** The cashier from the signed body. Set on writes; null on reads. */
  actor: PanelActor | null;
  /** The actors.id of this cashier, written to the *_by columns. Set on writes. */
  actorId: string;
  /** PANEL_ACTOR_ID: the shared id the previous deployment wrote. Set on writes. */
  panelId?: string;
  body: unknown;
  params: Record<string, string>;
}

export interface PanelAudit {
  target?: string | null;
  details?: Record<string, unknown>;
}

export type PanelOutcome =
  | { ok: true; data: unknown; audit?: PanelAudit }
  | {
      ok: false;
      code: PanelErrorCode;
      data?: unknown;
      audit?: PanelAudit;
      replayable?: boolean;
      message?: string;
    };

export function panelOk(data: unknown, audit?: PanelAudit): PanelOutcome {
  return { ok: true, data, audit };
}

/**
 * A failed outcome. Pass { replayable: false } for a failure the caller is
 * expected to resend with the same Idempotency-Key (a resumable partial
 * failure); it is then not stored for replay. `message` replaces the default
 * text of the code and must be text written for the cashier.
 */
export function panelFail(
  code: PanelErrorCode,
  data?: unknown,
  audit?: PanelAudit,
  options?: { replayable?: boolean; message?: string }
): PanelOutcome {
  return {
    ok: false,
    code,
    data,
    audit,
    ...(options?.replayable === false ? { replayable: false } : {}),
    ...(options?.message ? { message: options.message } : {}),
  };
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

const ACTOR_CACHE_MAX_ENTRIES = 500;
// One entry per cashier. The id never changes, so only the last role seen is
// kept: a new role goes back to the database, which stores it.
const actorCache = new Map<string, { role: string; id: string }>();

function actorCacheKey(panelId: string, actor: PanelActor) {
  return `${panelId}:${actor.name.toLowerCase()}`;
}

async function resolveActorId(panelId: string, actor: PanelActor): Promise<string | null> {
  const cacheKey = actorCacheKey(panelId, actor);
  const cached = actorCache.get(cacheKey);
  if (cached && cached.role === actor.role) return cached.id;
  try {
    const { data, error } = await getAdminClient().rpc("ensure_panel_actor", {
      p_panel_id: panelId,
      p_name: actor.name,
      p_role: actor.role,
    });
    const id = actorIdSchema.safeParse(data);
    if (error || !id.success) {
      console.error("[Panel API] ensure_panel_actor failed", error?.code ?? "no id");
      return null;
    }
    if (actorCache.size >= ACTOR_CACHE_MAX_ENTRIES) actorCache.clear();
    actorCache.set(cacheKey, { role: actor.role, id: id.data });
    return id.data;
  } catch (error) {
    console.error("[Panel API] ensure_panel_actor failed", error instanceof Error ? error.name : "unknown");
    return null;
  }
}

const JSON_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function respond(stored: StoredResponse, replayed = false) {
  return new Response(stored.body, {
    status: stored.status,
    headers: replayed ? { ...JSON_HEADERS, "Idempotent-Replayed": "true" } : JSON_HEADERS,
  });
}

function errorResponse(code: PanelErrorCode): StoredResponse {
  return { status: PANEL_ERRORS[code].status, body: JSON.stringify(panelErrorBody(code)) };
}

function fail(code: PanelErrorCode) {
  return respond(errorResponse(code));
}

/** "…890": the only part of a phone that may reach a log. */
export function maskPhoneTail(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 3 ? `…${digits.slice(-3)}` : null;
}

function writeAudit(entry: {
  action: string;
  key: PanelKey;
  actor: PanelActor | null;
  actorId: string | null;
  result: string;
  audit?: PanelAudit;
  replayed?: boolean;
}) {
  const { action, key, actor, actorId, result, audit, replayed } = entry;
  console.info(
    "[Admin Audit]",
    JSON.stringify({
      actorId,
      actorEmail: actor ? `panel:${actor.name}` : `panel:${key.id}`,
      actorRole: actor ? `panel:${actor.role}` : null,
      action,
      target: audit?.target ?? undefined,
      details: { keyId: key.id, scope: key.scope, result, ...(replayed ? { replayed: true } : {}), ...audit?.details },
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

/** Reads the body, cancelling the stream as soon as it passes the cap. Null when too large. */
async function readCappedBody(request: Request): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > PANEL_MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

type RouteContext = { params: Promise<Record<string, string>> };

export function panelRoute(
  config: { action: string; write: boolean },
  handler: (context: PanelContext) => Promise<PanelOutcome>
) {
  return async (request: Request, routeContext?: RouteContext): Promise<Response> => {
    const declaredLength = Number(request.headers.get("content-length") ?? "0");
    if (declaredLength > PANEL_MAX_BODY_BYTES) return fail("payload_too_large");
    const rawBody = await readCappedBody(request);
    if (rawBody === null) return fail("payload_too_large");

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

    // From here on the request is authenticated: every answer is audited.
    let actor: PanelActor | null = null;
    let actorId = "";
    let panelId = "";
    const refuse = (code: PanelErrorCode) => {
      writeAudit({ action: config.action, key, actor, actorId: actorId || null, result: code });
      return fail(code);
    };

    if (!perKeyLimiter(key.id)) return refuse("rate_limited");

    let body: unknown = null;
    if (rawBody.trim()) {
      try {
        body = JSON.parse(rawBody);
      } catch {
        return refuse("invalid_request");
      }
    }

    const run = async (): Promise<StoredResponse & { replayable: boolean }> => {
      const params = routeContext ? await routeContext.params : {};
      let outcome: PanelOutcome;
      try {
        const resolved = actor ? await resolveActorId(panelId, actor) : "";
        if (resolved === null) {
          outcome = panelFail("service_unavailable", undefined, undefined, {
            message: "Data kasir belum bisa dimuat. Coba lagi.",
          });
        } else {
          actorId = resolved;
          outcome = await handler({ key, isAdmin: keyGrantsAdmin(key), actor, actorId, panelId, body, params });
        }
      } catch (error) {
        console.error(
          "[Panel API] handler failed",
          JSON.stringify({
            action: config.action,
            keyId: key.id,
            error:
              error instanceof PanelDbError
                ? `db:${error.dbCode ?? "unknown"}`
                : error instanceof Error
                  ? error.name
                  : "unknown",
          })
        );
        outcome = panelFail("server_error");
      }

      writeAudit({
        action: config.action,
        key,
        actor,
        actorId: actorId || null,
        result: outcome.ok ? "ok" : outcome.code,
        audit: outcome.audit,
      });

      const status = outcome.ok ? 200 : PANEL_ERRORS[outcome.code].status;
      const responseBody = outcome.ok
        ? { ok: true, data: outcome.data }
        : { ...panelErrorBody(outcome.code, outcome.data), ...(outcome.message ? { message: outcome.message } : {}) };
      return {
        status,
        body: JSON.stringify(responseBody),
        replayable: status < 500 && (outcome.ok || outcome.replayable !== false),
      };
    };

    if (!config.write) return respond(await run());

    const configuredActorId = actorIdSchema.safeParse(process.env.PANEL_ACTOR_ID ?? "");
    if (!configuredActorId.success) {
      console.error("[Panel API] PANEL_ACTOR_ID is missing or not a uuid");
      return refuse("service_unavailable");
    }
    panelId = configuredActorId.data;
    actorId = panelId;

    const idempotencyKey = idempotencyKeySchema.safeParse(request.headers.get("idempotency-key") ?? "");
    if (!idempotencyKey.success) return refuse("idempotency_key_required");

    const parsedActor = actorSchema.safeParse(
      body && typeof body === "object" ? (body as Record<string, unknown>).actor : undefined
    );
    if (!parsedActor.success) return refuse("invalid_request");
    actor = parsedActor.data;
    actorId = actorCache.get(actorCacheKey(panelId, actor))?.id ?? panelId;

    const cacheKey = `${key.id}:${idempotencyKey.data}`;
    const requestHash = sha256Hex(`${request.method}\n${path}\n${rawBody}`);

    const replay = (stored: StoredResponse) => {
      writeAudit({
        action: config.action,
        key,
        actor,
        actorId,
        result: stored.status === 200 ? "ok" : String((JSON.parse(stored.body) as { code?: string }).code),
        replayed: true,
      });
      return respond(stored, true);
    };

    const cached = idempotencyCache.get(cacheKey);
    if (cached && cached.expiresAt >= Date.now()) {
      if (cached.requestHash !== requestHash) return refuse("idempotency_key_reused");
      return replay(cached);
    }

    // Same key already running in this instance: wait for its answer instead
    // of running the write a second time.
    const running = inFlight.get(cacheKey);
    if (running) {
      if (running.requestHash !== requestHash) return refuse("idempotency_key_reused");
      return replay(await running.response);
    }

    let settle: (stored: StoredResponse) => void = () => {};
    const response = new Promise<StoredResponse>((resolve) => {
      settle = resolve;
    });
    inFlight.set(cacheKey, { requestHash, response });

    let result: StoredResponse & { replayable: boolean } = { ...errorResponse("server_error"), replayable: false };
    try {
      result = await run();
      if (result.replayable) {
        const now = Date.now();
        if (idempotencyCache.size >= IDEMPOTENCY_MAX_ENTRIES) pruneIdempotencyCache(now);
        idempotencyCache.set(cacheKey, {
          requestHash,
          status: result.status,
          body: result.body,
          expiresAt: now + PANEL_IDEMPOTENCY_TTL_MS,
        });
      }
    } finally {
      inFlight.delete(cacheKey);
      settle(result);
    }
    return respond(result);
  };
}
