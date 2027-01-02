import { createHash, createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const db = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]>, fail: "" }));

vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({
  getAdminClient: () => ({
    from: (table: string) => {
      const checks: [string, unknown][] = [];
      const chain = {
        select: () => chain,
        eq(column: string, value: unknown) {
          checks.push([column, value]);
          return chain;
        },
        async order() {
          if (db.fail === table) return { data: null, error: { code: "XX000" } };
          return { data: (db.tables[table] ?? []).filter((item) => checks.every(([k, v]) => item[k] === v)), error: null };
        },
        async maybeSingle() {
          if (db.fail === table) return { data: null, error: { code: "XX000" } };
          const row = (db.tables[table] ?? []).find((item) => checks.every(([k, v]) => item[k] === v));
          return { data: row ?? null, error: null };
        },
      };
      return chain;
    },
  }),
}));

const SECRET = "full-secret-for-tests-0123456789abcdef";
const CODE = "KSP-2026-ABCD1234";
const PATH = "/api/panel/vouchers/price";

async function price(code: unknown = CODE, keyId = "panel-live", secret = SECRET) {
  const body = JSON.stringify({ code });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const hash = createHash("sha256").update(body, "utf8").digest("hex");
  const signature = createHmac("sha256", secret).update([timestamp, "POST", PATH, hash].join("\n"), "utf8").digest("hex");
  const { POST } = await import("@/app/api/panel/vouchers/price/route");
  const response = await POST(
    new Request("https://voucher.kalanaraspa.com" + PATH, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Panel-Key-Id": keyId,
        "X-Panel-Timestamp": timestamp,
        "X-Panel-Signature": signature,
      },
      body,
    })
  );
  return { status: response.status, body: (await response.json()) as { ok: boolean; code?: string; data?: Record<string, unknown> } };
}
const voucher = (over: Record<string, unknown> = {}) => [
  { id: "v1", code: CODE, list_amount: 280000, paid_amount: 252000, ...over },
];
const session = (over: Record<string, unknown> = {}) => ({
  id: "s1", voucher_id: "v1", position: 1, treatment_name: "Hot Stone", duration: 90,
  list_amount: 180000, paid_amount: 162000, redeemed_at: "2026-12-31T09:00:00Z", ...over,
});

beforeEach(() => {
  vi.resetModules();
  db.fail = "";
  db.tables = {
    voucher_overview: voucher(),
    voucher_sessions: [
      session(),
      session({ id: "s2", position: 2, treatment_name: "Facial", duration: 60, list_amount: 100000, paid_amount: 90000, redeemed_at: null }),
    ],
  };
  vi.stubEnv(
    "PANEL_API_KEYS",
    JSON.stringify([
      { id: "panel-live", secret: SECRET, scope: "full" },
      { id: "panel-staging", secret: SECRET, scope: "staging" },
    ])
  );
  vi.stubEnv("PANEL_ACTOR_ID", "0a0a0a0a-0000-4000-8000-000000000001");
});
afterEach(() => vi.unstubAllEnvs());

describe("POST /api/panel/vouchers/price", () => {
  test("returns the voucher price and the price of each session", async () => {
    expect((await price(" ksp-2026-abcd1234 ")).body).toEqual({
      ok: true,
      data: {
        code: CODE,
        listAmount: 280000,
        paidAmount: 252000,
        sessions: [
          { sessionId: "s1", position: 1, sessionName: "Hot Stone", duration: 90, listAmount: 180000, paidAmount: 162000, redeemed: true },
          { sessionId: "s2", position: 2, sessionName: "Facial", duration: 60, listAmount: 100000, paidAmount: 90000, redeemed: false },
        ],
      },
    });
  });
  test("no linked order: null, not a guess", async () => {
    db.tables.voucher_overview = voucher({ paid_amount: null });
    db.tables.voucher_sessions = [session({ paid_amount: null })];
    expect((await price()).body.data).toMatchObject({ listAmount: 280000, paidAmount: null, sessions: [{ paidAmount: null }] });
  });
  test("a staging key may read", async () => {
    expect((await price(CODE, "panel-staging")).status).toBe(200);
  });
  test("refusals: unsigned, malformed, unknown code, database error", async () => {
    expect((await price(CODE, "panel-live", "wrong")).status).toBe(401);
    expect((await price("KSP")).status).toBe(400);
    expect((await price("KSP-2026-ZZZZZZZZ")).body.code).toBe("voucher_not_found");
    db.fail = "voucher_sessions";
    expect((await price()).status).toBe(500);
  });
});
