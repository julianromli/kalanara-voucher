import { createHash, createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

// Signed requests against the redeem and restore handlers, with one in-memory
// vouchers table that applies the same conditions the SQL update carries.

type Voucher = { id: string; code: string; expiry_date: string; is_redeemed: boolean; redeemed_at: string | null };
const db = vi.hoisted(() => ({ rows: [] as Voucher[], fail: false }));
const cache = vi.hoisted(() => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn() }));

vi.mock("next/cache", () => cache);
vi.mock("@/lib/supabase/admin", () => ({
  getAdminClient: () => ({
    from: () => {
      const checks: ((row: Voucher) => boolean)[] = [];
      let patch: Partial<Voucher> | null = null;
      const time = (value: unknown) => new Date(String(value)).getTime();
      const chain = {
        select: () => chain,
        update(values: Partial<Voucher>) {
          patch = values;
          return chain;
        },
        eq(column: keyof Voucher, value: unknown) {
          checks.push((row) =>
            column === "redeemed_at" ? row.redeemed_at !== null && time(row.redeemed_at) === time(value) : row[column] === value
          );
          return chain;
        },
        gte(column: keyof Voucher, value: unknown) {
          checks.push((row) => time(row[column]) >= time(value));
          return chain;
        },
        async maybeSingle() {
          if (db.fail) return { data: null, error: { code: "XX000" } };
          const row = db.rows.find((candidate) => checks.every((check) => check(candidate)));
          if (row && patch) Object.assign(row, patch);
          return { data: row ? { ...row } : null, error: null };
        },
      };
      return chain;
    },
  }),
}));

const SECRET = "full-secret-for-tests-0123456789abcdef";
const CODE = "KSP-2026-ABCD1234";
const AT = "2026-12-31T16:05:00+07:00";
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
  db.rows = [{ id: "v1", code: CODE, expiry_date: "2027-06-30T00:00:00Z", is_redeemed: false, redeemed_at: null }];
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
  test("marks the voucher redeemed at the receipt time and refreshes the admin", async () => {
    const result = await call("redeem", { code: "ksp-2026-abcd1234" });
    expect(result.body).toMatchObject({ ok: true, data: { code: CODE, replayed: false } });
    expect(db.rows[0]).toMatchObject({ is_redeemed: true, redeemed_at: "2026-12-31T09:05:00.000Z" });
    expect(cache.revalidateTag).toHaveBeenCalledTimes(1);
  });

  test("a retry from the same receipt succeeds, another redemption is refused", async () => {
    await call("redeem");
    expect((await call("redeem")).body).toMatchObject({ ok: true, data: { replayed: true } });
    const other = await call("redeem", { redeemedAt: "2026-12-31T16:04:00+07:00", receiptKey: "OG-261231-011" });
    expect(other.status).toBe(409);
    expect(other.body.code).toBe("voucher_already_redeemed");
  });

  test("two receipts at the same time: one wins", async () => {
    const results = await Promise.all([call("redeem"), call("redeem", { redeemedAt: "2026-12-31T16:04:00+07:00" })]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
  });

  test("an expired voucher is refused, one that expired after the receipt is not", async () => {
    db.rows[0].expiry_date = "2026-12-30T00:00:00Z";
    expect((await call("redeem")).body.code).toBe("voucher_expired");
    db.rows[0].expiry_date = "2026-12-31T09:05:30Z";
    expect((await call("redeem")).status).toBe(200);
  });

  test("unknown code, bad code, and a redemption time out of range", async () => {
    expect((await call("redeem", { code: "KSP-2026-ZZZZZZZZ" })).body.code).toBe("voucher_not_found");
    for (const over of [{ code: "0BR12X" }, { redeemedAt: "2026-11-01T10:00:00+07:00" }, { redeemedAt: "2027-01-02T10:00:00+07:00" }]) {
      expect((await call("redeem", over)).body.code).toBe("invalid_request");
    }
    expect(db.rows[0].is_redeemed).toBe(false);
  });

  test("a staging key never changes a voucher", async () => {
    expect((await call("redeem", {}, "panel-staging")).body.code).toBe("staging_write_forbidden");
    expect((await call("restore", {}, "panel-staging")).body.code).toBe("staging_write_forbidden");
    expect(db.rows[0].is_redeemed).toBe(false);
  });

  test("a database failure is a 500", async () => {
    db.fail = true;
    expect((await call("redeem")).status).toBe(500);
  });
});

describe("panel voucher restore", () => {
  test("undoes the receipt's own redemption, and a retry is harmless", async () => {
    await call("redeem");
    expect((await call("restore")).body).toMatchObject({ ok: true, data: { replayed: false } });
    expect(db.rows[0]).toMatchObject({ is_redeemed: false, redeemed_at: null });
    expect((await call("restore")).body).toMatchObject({ ok: true, data: { replayed: true } });
  });

  test("leaves a redemption made elsewhere alone", async () => {
    Object.assign(db.rows[0], { is_redeemed: true, redeemed_at: "2026-12-31T08:00:00.123Z" });
    const result = await call("restore");
    expect(result.status).toBe(409);
    expect(result.body.code).toBe("voucher_redemption_mismatch");
    expect(db.rows[0].is_redeemed).toBe(true);
  });
});
