import { createHash, createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

// Signed requests against the redeem and restore handlers. The database owns
// the redemption rules (test/sql/sales-lifecycle.test.sql); these tests cover
// what is sent to it and how its answers are mapped.

const ACTOR = "0b0b0b0b-0000-4000-8000-000000000002";
const db = vi.hoisted(() => ({
  result: {} as Record<string, unknown>,
  fail: false,
  calls: [] as { name: string; args: Record<string, unknown> }[],
}));
const cache = vi.hoisted(() => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn() }));

vi.mock("next/cache", () => cache);
vi.mock("@/lib/supabase/admin", () => ({
  getAdminClient: () => ({
    async rpc(name: string, args: Record<string, unknown>) {
      if (name === "ensure_panel_actor") return { data: "0b0b0b0b-0000-4000-8000-000000000002", error: null };
      db.calls.push({ name, args });
      return db.fail ? { data: null, error: { code: "XX000" } } : { data: db.result, error: null };
    },
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({ data: { treatment_name: "Hot Stone" }, error: null }),
      };
      return chain;
    },
  }),
}));

const SECRET = "full-secret-for-tests-0123456789abcdef";
const CODE = "KSP-2026-ABCD1234";
const AT = "2026-12-31T16:05:00+07:00";
const ISO = "2026-12-31T09:05:00.000Z";
const SESSION = "5e550000-0000-4000-8000-000000000001";
const OTHER_SESSION = "5e550000-0000-4000-8000-000000000002";
const progress = { voucher_id: "v1", code: CODE, session_count: 3, redeemed_session_count: 1, remaining_sessions: 2, fully_redeemed: false };
const redeemed = { ...progress, session_id: SESSION, position: 1, treatment_name: "Hot Stone", redeemed_at: "2026-12-31T09:05:00+00:00" };
const fields = { sessionId: SESSION, sessionName: "Hot Stone", remainingSessions: 2, totalSessions: 3 };
let idem = 0;

async function call(action: "redeem" | "restore", over: Record<string, unknown> = {}, keyId = "panel-live") {
  const path = `/api/panel/vouchers/${action}`;
  const body = JSON.stringify({ code: CODE, receiptKey: "OG-261231-010", redeemedAt: AT, actor: { name: "Sari", role: "kasir" }, ...over });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const hash = createHash("sha256").update(body, "utf8").digest("hex");
  const signature = createHmac("sha256", SECRET).update([timestamp, "POST", path, hash].join("\n"), "utf8").digest("hex");
  const { POST } =
    action === "redeem"
      ? await import("@/app/api/panel/vouchers/redeem/route")
      : await import("@/app/api/panel/vouchers/restore/route");
  const response = await POST(
    new Request("https://voucher.kalanaraspa.com" + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": "v-" + ++idem,
        "X-Panel-Key-Id": keyId,
        "X-Panel-Timestamp": timestamp,
        "X-Panel-Signature": signature,
      },
      body,
    })
  );
  return { status: response.status, body: (await response.json()) as { ok: boolean; code?: string; data?: Record<string, unknown> } };
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-31T09:06:00Z") });
  db.fail = false;
  db.calls = [];
  db.result = { status: "ok", ...redeemed };
  cache.revalidateTag.mockClear();
  vi.stubEnv(
    "PANEL_API_KEYS",
    JSON.stringify([
      { id: "panel-live", secret: SECRET, scope: "full" },
      { id: "panel-staging", secret: SECRET, scope: "staging" },
    ])
  );
  vi.stubEnv("PANEL_ACTOR_ID", "0a0a0a0a-0000-4000-8000-000000000001");
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("panel voucher redeem", () => {
  test("redeems through the database as the cashier and refreshes the admin", async () => {
    const result = await call("redeem", { code: "ksp-2026-abcd1234" });
    expect(result.body).toEqual({ ok: true, data: { code: CODE, redeemedAt: ISO, replayed: false, ...fields } });
    expect(db.calls).toEqual([
      {
        name: "redeem_voucher",
        args: { p_code: CODE, p_actor_id: ACTOR, p_source: "panel", p_redeemed_at: ISO, p_receipt_key: "OG-261231-010", p_session_id: null },
      },
    ]);
    expect(cache.revalidateTag).toHaveBeenCalledTimes(1);
  });

  test("passes a chosen session", async () => {
    await call("redeem", { sessionId: SESSION });
    expect(db.calls[0].args.p_session_id).toBe(SESSION);
    db.result = { status: "session_not_found" };
    const missing = await call("redeem", { sessionId: OTHER_SESSION });
    expect(missing).toMatchObject({ status: 400, body: { code: "invalid_request", data: { reason: "session_not_found" } } });
  });

  test("a retry from the same receipt succeeds without a refresh", async () => {
    db.result = { status: "replayed", ...redeemed };
    expect((await call("redeem")).body).toEqual({ ok: true, data: { code: CODE, redeemedAt: ISO, replayed: true, ...fields } });
    expect(cache.revalidateTag).not.toHaveBeenCalled();
    const other = await call("redeem", { sessionId: OTHER_SESSION });
    expect(other).toMatchObject({ status: 409, body: { code: "receipt_conflict", data: { sessionId: SESSION } } });
  });

  test.each([
    [{ status: "not_found" }, 404, "voucher_not_found", undefined],
    [{ status: "already_redeemed", redeemed_at: ISO }, 409, "voucher_already_redeemed", { redeemedAt: ISO }],
    [{ status: "expired" }, 409, "voucher_expired", undefined],
    [{ status: "voided" }, 409, "voucher_expired", { voided: true }],
  ])("maps %o", async (answer, status, code, data) => {
    db.result = answer;
    const result = await call("redeem");
    expect(result.status).toBe(status);
    expect(result.body.code).toBe(code);
    expect(result.body.data).toEqual(data);
  });

  test("bad code, bad session, and a redemption time out of range", async () => {
    for (const over of [
      { code: "0BR12X" },
      { sessionId: "first" },
      { redeemedAt: "2026-11-01T10:00:00+07:00" },
      { redeemedAt: "2027-01-02T10:00:00+07:00" },
    ]) {
      expect((await call("redeem", over)).body.code).toBe("invalid_request");
    }
    expect(db.calls).toEqual([]);
  });

  test("a staging key never changes a voucher", async () => {
    expect((await call("redeem", {}, "panel-staging")).body.code).toBe("staging_write_forbidden");
    expect((await call("restore", {}, "panel-staging")).body.code).toBe("staging_write_forbidden");
    expect(db.calls).toEqual([]);
  });

  test("a database failure or an unknown answer is a 500", async () => {
    db.result = { status: "surprise" };
    expect((await call("redeem")).status).toBe(500);
    db.fail = true;
    expect((await call("redeem")).status).toBe(500);
    expect((await call("restore")).status).toBe(500);
  });
});

describe("panel voucher restore", () => {
  test("undoes the receipt's own redemption", async () => {
    db.result = { status: "ok", ...progress, session_id: SESSION };
    expect((await call("restore")).body).toEqual({ ok: true, data: { code: CODE, replayed: false, ...fields } });
    expect(db.calls).toEqual([
      { name: "restore_voucher", args: { p_code: CODE, p_actor_id: ACTOR, p_redeemed_at: ISO, p_receipt_key: "OG-261231-010" } },
    ]);
    expect(cache.revalidateTag).toHaveBeenCalledTimes(1);
  });

  test("a retry is harmless", async () => {
    db.result = { status: "replayed", ...progress };
    expect((await call("restore")).body.data).toEqual({
      code: CODE, replayed: true, sessionId: null, sessionName: null, remainingSessions: 2, totalSessions: 3,
    });
    expect(cache.revalidateTag).not.toHaveBeenCalled();
  });

  test("leaves a redemption made elsewhere alone", async () => {
    db.result = { status: "mismatch", redeemed_at: ISO };
    expect(await call("restore")).toMatchObject({ status: 409, body: { code: "voucher_redemption_mismatch", data: { redeemedAt: ISO } } });
    db.result = { status: "not_found" };
    expect((await call("restore")).body.code).toBe("voucher_not_found");
  });
});
