import { createHash, createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

// The panel API is tested through its route handlers, the way the panel
// worker calls it: a signed HTTP request in, {ok, data} / {ok:false, code} out.
// Only the Supabase client is faked (getAdminClient), at the table/RPC level.

type DbResult = { data?: unknown; error?: { code?: string; message?: string } | null; count?: number | null };
type QueryRecord = {
  table: string;
  op: "select" | "insert";
  columns?: string;
  options?: { count?: string; head?: boolean };
  filters: [string, string, unknown][];
  payload?: unknown;
};

const db = vi.hoisted(() => ({
  tables: {} as Record<string, (query: QueryRecord, mode: string) => DbResult>,
  rpcs: {} as Record<string, (args: Record<string, unknown>) => DbResult>,
  calls: [] as { kind: string; name: string; args: unknown }[],
}));

vi.mock("@/lib/supabase/admin", () => {
  function builder(table: string) {
    const query: QueryRecord = { table, op: "select", filters: [] };
    const run = (mode: string) => {
      db.calls.push({ kind: "table", name: table, args: query });
      const handler = db.tables[table];
      const result = handler ? handler(query, mode) : { data: null, error: null };
      return Promise.resolve({ data: null, error: null, count: null, ...result });
    };
    const chain: Record<string, unknown> = {
      select(columns?: string, options?: QueryRecord["options"]) {
        if (query.op === "select") {
          query.columns = columns;
          query.options = options;
        }
        return chain;
      },
      insert(payload: unknown) {
        query.op = "insert";
        query.payload = payload;
        return chain;
      },
      eq(column: string, value: unknown) {
        query.filters.push(["eq", column, value]);
        return chain;
      },
      gte(column: string, value: unknown) {
        query.filters.push(["gte", column, value]);
        return chain;
      },
      is(column: string, value: unknown) {
        query.filters.push(["is", column, value]);
        return chain;
      },
      order: () => chain,
      limit: () => chain,
      maybeSingle: () => run("maybeSingle"),
      single: () => run("single"),
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
        run("many").then(resolve, reject),
    };
    return chain;
  }
  return {
    getAdminClient: () => ({
      from: (table: string) => builder(table),
      rpc: (name: string, args: Record<string, unknown>) => {
        db.calls.push({ kind: "rpc", name, args });
        const handler = db.rpcs[name];
        return Promise.resolve({ data: null, error: null, ...(handler ? handler(args) : {}) });
      },
    }),
  };
});

const FULL_SECRET = "full-secret-for-tests-0123456789abcdef";
const STAGING_SECRET = "staging-secret-for-tests-0123456789abcd";
const ADMIN_SECRET = "admin-secret-for-tests-0123456789abcdefgh";
const PANEL_ID = "0a0a0a0a-0000-4000-8000-000000000001";
const CASHIER_ID = "0c0c0c0c-0000-4000-8000-000000000003";
const MEMBER_ID = "11111111-1111-4111-8111-111111111111";
const TEST_MEMBER_ID = "22222222-2222-4222-8222-222222222222";
const SERVICE_ID = "33333333-3333-4333-8333-333333333333";
const STAMP_ID = "44444444-4444-4444-8444-444444444444";
const CLAIM_ID = "55555555-5555-4555-8555-555555555555";
const MEMBER_PHONE = "6281234567890";
const TEST_PHONE = "6281299990000";

const kasir = { name: "Sari", role: "kasir" };
const admin = { name: "Wildan", role: "admin" };
const asAdmin = { keyId: "panel-admin", secret: ADMIN_SECRET };

let idem = 0;

function sign(
  method: string,
  path: string,
  body: string,
  options: { keyId?: string; secret?: string; timestamp?: number } = {}
) {
  const timestamp = String(options.timestamp ?? Math.floor(Date.now() / 1000));
  const bodyHash = createHash("sha256").update(body, "utf8").digest("hex");
  const signature = createHmac("sha256", options.secret ?? FULL_SECRET)
    .update([timestamp, method, path, bodyHash].join("\n"), "utf8")
    .digest("hex");
  return {
    "X-Panel-Key-Id": options.keyId ?? "panel-live",
    "X-Panel-Timestamp": timestamp,
    "X-Panel-Signature": signature,
  };
}

function panelRequest(
  method: string,
  path: string,
  payload?: unknown,
  options: {
    keyId?: string;
    secret?: string;
    timestamp?: number;
    idempotencyKey?: string | null;
    headers?: Record<string, string>;
    rawBody?: string;
  } = {}
) {
  const body = options.rawBody ?? (payload === undefined ? "" : JSON.stringify(payload));
  const headers: Record<string, string> = {
    ...sign(method, path, body, options),
    ...(body ? { "Content-Type": "application/json" } : {}),
    ...options.headers,
  };
  if (method !== "GET") {
    const key = options.idempotencyKey === undefined ? "idem-" + ++idem : options.idempotencyKey;
    if (key) headers["Idempotency-Key"] = key;
  }
  return new Request("https://voucher.kalanaraspa.com" + path, {
    method,
    headers,
    body: method === "GET" ? undefined : body,
  });
}

function params(values: Record<string, string>) {
  return { params: Promise.resolve(values) };
}

function summaryRow(id = MEMBER_ID, phone = MEMBER_PHONE) {
  return {
    status: "ok",
    member: {
      id,
      name: "Rina",
      phone,
      birth_date: "1990-05-01",
      wa_consent: true,
      member_code: "KSP123",
      source: "cashier",
      created_at: "2026-01-01T00:00:00Z",
      card_token: "secret-card-token-abcdef",
    },
    stamp_count: 3,
    base_tier: 0,
    effective_tier: 0,
    cycle_start: "2026-01-01",
    rolled_cycles: 0,
    tier_before: null,
    reset_on: "2027-01-01",
    birthday: {
      eligible: false,
      redeemed: false,
      occurrence: "2027-05-01",
      window_start: "2027-04-24",
      window_end: "2027-05-08",
      birthday_year: 2027,
    },
    last_treatment: null,
    rewards: [],
    stamps: [],
    claims: [],
    birthday_redemptions: [],
  };
}

function membersTable(extra: Record<string, { id: string; phone: string }> = {}) {
  const rows = [
    { id: MEMBER_ID, phone: MEMBER_PHONE },
    { id: TEST_MEMBER_ID, phone: TEST_PHONE },
    ...Object.values(extra),
  ];
  return (query: QueryRecord) => {
    if (query.op === "insert") return { data: { id: "99999999-9999-4999-8999-999999999999" }, error: null };
    const byId = query.filters.find(([, column]) => column === "id")?.[2];
    const byPhone = query.filters.find(([, column]) => column === "phone")?.[2];
    const row = rows.find((candidate) => candidate.id === byId || candidate.phone === byPhone) ?? null;
    return { data: row, error: null };
  };
}

function rpcCalls(name: string) {
  return db.calls.filter((call) => call.kind === "rpc" && call.name === name);
}

async function json(response: Response) {
  return response.json() as Promise<Record<string, unknown>>;
}

let infoSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.resetModules();
  db.tables = { members: membersTable() };
  db.rpcs = {
    get_member_summary: (args) => ({ data: summaryRow(String(args.p_member_id)) }),
    ensure_panel_actor: () => ({ data: CASHIER_ID }),
  };
  db.calls = [];
  vi.stubEnv(
    "PANEL_API_KEYS",
    JSON.stringify([
      { id: "panel-live", secret: FULL_SECRET, scope: "full" },
      { id: "panel-staging", secret: STAGING_SECRET, scope: "staging" },
      { id: "panel-admin", secret: ADMIN_SECRET, scope: "admin" },
    ])
  );
  vi.stubEnv("PANEL_ACTOR_ID", PANEL_ID);
  vi.stubEnv("PANEL_STAGING_TEST_HP", "0812-9999-0000");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://voucher.kalanaraspa.com");
  infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("panel request signing", () => {
  test("a correctly signed request is served", async () => {
    const { GET } = await import("@/app/api/panel/services/route");
    db.tables.services = () => ({ data: [{ id: SERVICE_ID, name: "Totok", duration: 60 }] });

    const response = await GET(panelRequest("GET", "/api/panel/services"));

    expect(response.status).toBe(200);
    expect(await json(response)).toEqual({
      ok: true,
      data: { services: [{ id: SERVICE_ID, name: "Totok", duration: 60 }] },
    });
  });

  test.each([
    ["a wrong secret", { secret: "not-the-secret-but-long-enough-000000" }],
    ["an unknown key id", { keyId: "panel-old" }],
    ["a timestamp 90 s old", { timestamp: Math.floor(Date.now() / 1000) - 90 }],
    ["a timestamp 90 s ahead", { timestamp: Math.floor(Date.now() / 1000) + 90 }],
  ])("rejects %s with the same 401 and never reads the database", async (_label, options) => {
    const { POST } = await import("@/app/api/panel/members/lookup/route");

    const response = await POST(
      panelRequest("POST", "/api/panel/members/lookup", { phone: MEMBER_PHONE }, options)
    );

    expect(response.status).toBe(401);
    expect(await json(response)).toEqual({
      ok: false,
      code: "unauthorized",
      message: "Permintaan panel tidak sah.",
    });
    expect(db.calls).toHaveLength(0);
  });

  test("rejects a body changed after signing", async () => {
    const { POST } = await import("@/app/api/panel/members/lookup/route");
    const signed = sign("POST", "/api/panel/members/lookup", JSON.stringify({ phone: MEMBER_PHONE }));

    const response = await POST(
      new Request("https://voucher.kalanaraspa.com/api/panel/members/lookup", {
        method: "POST",
        headers: { ...signed, "Idempotency-Key": "x-1" },
        body: JSON.stringify({ phone: "6281111111111" }),
      })
    );

    expect(response.status).toBe(401);
  });

  test("rejects a signature made for another path", async () => {
    const { POST } = await import("@/app/api/panel/members/lookup/route");
    const body = JSON.stringify({ phone: MEMBER_PHONE });

    const response = await POST(
      new Request("https://voucher.kalanaraspa.com/api/panel/members/lookup", {
        method: "POST",
        headers: sign("POST", "/api/panel/members/list", body),
        body,
      })
    );

    expect(response.status).toBe(401);
  });

  test("answers 503 when no panel keys are configured", async () => {
    vi.stubEnv("PANEL_API_KEYS", "");
    const { GET } = await import("@/app/api/panel/services/route");

    const response = await GET(panelRequest("GET", "/api/panel/services"));

    expect(response.status).toBe(503);
    expect((await json(response)).code).toBe("service_unavailable");
  });

  test("rejects a body over 32 KB before checking anything else", async () => {
    const { POST } = await import("@/app/api/panel/members/lookup/route");

    const response = await POST(
      panelRequest("POST", "/api/panel/members/lookup", undefined, {
        rawBody: JSON.stringify({ phone: MEMBER_PHONE, pad: "x".repeat(33 * 1024) }),
      })
    );

    expect(response.status).toBe(413);
    expect((await json(response)).code).toBe("payload_too_large");
  });

  test("limits each key to 120 requests a minute", async () => {
    const { GET } = await import("@/app/api/panel/services/route");
    db.tables.services = () => ({ data: [] });

    for (let i = 0; i < 120; i++) {
      expect((await GET(panelRequest("GET", "/api/panel/services"))).status).toBe(200);
    }
    const response = await GET(panelRequest("GET", "/api/panel/services"));

    expect(response.status).toBe(429);
    expect((await json(response)).code).toBe("rate_limited");
  });
});

describe("writes", () => {
  test("need an Idempotency-Key", async () => {
    const { POST } = await import("@/app/api/panel/members/[id]/birthday/redeem/route");

    const response = await POST(
      panelRequest("POST", "/api/panel/members/" + MEMBER_ID + "/birthday/redeem", { actor: kasir }, {
        idempotencyKey: null,
      }),
      params({ id: MEMBER_ID })
    );

    expect(response.status).toBe(400);
    expect((await json(response)).code).toBe("idempotency_key_required");
    expect(rpcCalls("member_redeem_birthday_for_service")).toHaveLength(0);
  });

  test("need the cashier as actor", async () => {
    const { POST } = await import("@/app/api/panel/members/[id]/birthday/redeem/route");

    const response = await POST(
      panelRequest("POST", "/api/panel/members/" + MEMBER_ID + "/birthday/redeem", {}),
      params({ id: MEMBER_ID })
    );

    expect(response.status).toBe(400);
    expect((await json(response)).code).toBe("invalid_request");
  });

  test("a retry with the same Idempotency-Key replays the first answer without writing again", async () => {
    const { POST } = await import("@/app/api/panel/members/[id]/birthday/redeem/route");
    db.rpcs.member_redeem_birthday_for_service = () => ({
      data: { status: "ok", redemption_id: "r-1", birthday_year: 2026 },
    });
    const path = "/api/panel/members/" + MEMBER_ID + "/birthday/redeem";

    const first = await POST(panelRequest("POST", path, { actor: kasir }, { idempotencyKey: "nota-77-ultah" }), params({ id: MEMBER_ID }));
    const second = await POST(panelRequest("POST", path, { actor: kasir }, { idempotencyKey: "nota-77-ultah" }), params({ id: MEMBER_ID }));

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await json(second)).toEqual(await json(first));
    expect(second.headers.get("Idempotent-Replayed")).toBe("true");
    expect(rpcCalls("member_redeem_birthday_for_service")).toHaveLength(1);
  });

  test("the same Idempotency-Key with a different body is refused", async () => {
    const { POST } = await import("@/app/api/panel/members/[id]/birthday/redeem/route");
    db.rpcs.member_redeem_birthday_for_service = () => ({ data: { status: "ok", redemption_id: "r-1" } });
    const path = "/api/panel/members/" + MEMBER_ID + "/birthday/redeem";

    await POST(panelRequest("POST", path, { actor: kasir }, { idempotencyKey: "k-1" }), params({ id: MEMBER_ID }));
    const response = await POST(
      panelRequest("POST", path, { actor: kasir, serviceName: "Totok" }, { idempotencyKey: "k-1" }),
      params({ id: MEMBER_ID })
    );

    expect(response.status).toBe(409);
    expect((await json(response)).code).toBe("idempotency_key_reused");
  });

  test("are audited with the cashier and a masked phone, never the full phone or member name", async () => {
    const { POST } = await import("@/app/api/panel/members/route");

    await POST(
      panelRequest("POST", "/api/panel/members", {
        name: "Rina Wulandari",
        phone: "0812 3456 7890",
        birthDate: "1990-05-01",
        waConsent: true,
        actor: kasir,
      })
    );

    const audit = infoSpy.mock.calls.find((call: unknown[]) => call[0] === "[Admin Audit]");
    expect(audit).toBeTruthy();
    const entry = JSON.parse(String(audit?.[1]));
    expect(entry).toMatchObject({
      actorId: CASHIER_ID,
      actorEmail: "panel:Sari",
      actorRole: "panel:kasir",
      action: "panel.member_register",
    });
    expect(entry.details.phone).toBe("…890");
    const logged = JSON.stringify(infoSpy.mock.calls);
    expect(logged).not.toContain("6281234567890");
    expect(logged).not.toContain("Rina");
  });

  test("a database error becomes a generic 500 without the database text", async () => {
    const { POST } = await import("@/app/api/panel/members/[id]/birthday/redeem/route");
    db.rpcs.member_redeem_birthday_for_service = () => ({
      error: { code: "XX000", message: "relation member_birthday_redemptions exploded at 6281234567890" },
    });

    const response = await POST(
      panelRequest("POST", "/api/panel/members/" + MEMBER_ID + "/birthday/redeem", { actor: kasir }),
      params({ id: MEMBER_ID })
    );

    expect(response.status).toBe(500);
    const body = await json(response);
    expect(body.code).toBe("server_error");
    expect(JSON.stringify(body)).not.toContain("exploded");
  });
});

describe("staging key", () => {
  test("may read any member", async () => {
    const { POST } = await import("@/app/api/panel/members/lookup/route");

    const response = await POST(
      panelRequest("POST", "/api/panel/members/lookup", { phone: MEMBER_PHONE }, {
        keyId: "panel-staging",
        secret: STAGING_SECRET,
      })
    );

    expect(response.status).toBe(200);
  });

  test("may not write to a real member", async () => {
    const { POST } = await import("@/app/api/panel/members/[id]/stamps/route");

    const response = await POST(
      panelRequest(
        "POST",
        "/api/panel/members/" + MEMBER_ID + "/stamps",
        { serviceId: SERVICE_ID, count: 2, receiptKey: "nota-1", actor: kasir },
        { keyId: "panel-staging", secret: STAGING_SECRET }
      ),
      params({ id: MEMBER_ID })
    );

    expect(response.status).toBe(403);
    expect((await json(response)).code).toBe("staging_write_forbidden");
    expect(rpcCalls("panel_add_stamps")).toHaveLength(0);
  });

  test("may write to the test member from PANEL_STAGING_TEST_HP", async () => {
    const { POST } = await import("@/app/api/panel/members/[id]/stamps/route");
    db.rpcs.panel_add_stamps = () => ({ data: { status: "ok", added: 2, stamp_ids: ["a", "b"] } });

    const response = await POST(
      panelRequest(
        "POST",
        "/api/panel/members/" + TEST_MEMBER_ID + "/stamps",
        { serviceId: SERVICE_ID, count: 2, receiptKey: "nota-1", actor: kasir },
        { keyId: "panel-staging", secret: STAGING_SECRET }
      ),
      params({ id: TEST_MEMBER_ID })
    );

    expect(response.status).toBe(200);
  });

  test("may only register the test phone", async () => {
    const { POST } = await import("@/app/api/panel/members/route");

    const response = await POST(
      panelRequest(
        "POST",
        "/api/panel/members",
        { name: "Orang Asli", phone: "081234567891", birthDate: "1990-01-01", waConsent: false, actor: kasir },
        { keyId: "panel-staging", secret: STAGING_SECRET }
      )
    );

    expect(response.status).toBe(403);
    expect(db.calls.some((call) => (call.args as QueryRecord)?.op === "insert")).toBe(false);
  });

  test("may not move the test member to another phone", async () => {
    const { PATCH } = await import("@/app/api/panel/members/[id]/route");

    const response = await PATCH(
      panelRequest(
        "PATCH",
        "/api/panel/members/" + TEST_MEMBER_ID,
        { name: "Uji", phone: "081234567891", birthDate: "1990-01-01", waConsent: false, actor: kasir },
        { keyId: "panel-staging", secret: STAGING_SECRET }
      ),
      params({ id: TEST_MEMBER_ID })
    );

    expect(response.status).toBe(403);
    expect(rpcCalls("member_update_profile")).toHaveLength(0);
  });
});

describe("POST /api/panel/members/lookup", () => {
  test("finds a member by a local 08 number and hides the card token", async () => {
    const { POST } = await import("@/app/api/panel/members/lookup/route");

    const response = await POST(panelRequest("POST", "/api/panel/members/lookup", { phone: "0812-3456-7890" }));

    expect(response.status).toBe(200);
    const body = await json(response);
    expect(body.data).toMatchObject({
      found: true,
      member: { id: MEMBER_ID, phone: MEMBER_PHONE, stampCount: 3, cardUrl: "https://voucher.kalanaraspa.com/m/secret-card-token-abcdef" },
    });
    expect((body.data as { member: Record<string, unknown> }).member).not.toHaveProperty("cardToken");
    const lookup = db.calls.find((call) => call.name === "members") as { args: QueryRecord };
    expect(lookup.args.filters).toContainEqual(["eq", "phone", MEMBER_PHONE]);
  });

  test("says not found for a phone with no card", async () => {
    const { POST } = await import("@/app/api/panel/members/lookup/route");

    const response = await POST(panelRequest("POST", "/api/panel/members/lookup", { phone: "081100000000" }));

    expect(await json(response)).toEqual({ ok: true, data: { found: false } });
  });

  test("rejects a phone that is not an Indonesian mobile number", async () => {
    const { POST } = await import("@/app/api/panel/members/lookup/route");

    const response = await POST(panelRequest("POST", "/api/panel/members/lookup", { phone: "12" }));

    expect(response.status).toBe(400);
    expect((await json(response)).code).toBe("invalid_phone");
  });
});

describe("POST /api/panel/members (register)", () => {
  test("registers a cashier member under the panel actor", async () => {
    const { POST } = await import("@/app/api/panel/members/route");

    const response = await POST(
      panelRequest("POST", "/api/panel/members", {
        name: "Rina",
        phone: "0812 3456 0000",
        birthDate: "1990-05-01",
        waConsent: true,
        actor: kasir,
      })
    );

    expect(response.status).toBe(200);
    const insert = db.calls.find((call) => (call.args as QueryRecord).op === "insert") as { args: QueryRecord };
    expect(insert.args.payload).toMatchObject({
      name: "Rina",
      phone: "6281234560000",
      birth_date: "1990-05-01",
      wa_consent: true,
      source: "cashier",
      created_by: CASHIER_ID,
    });
  });

  test("reports an existing member for a taken phone", async () => {
    const { POST } = await import("@/app/api/panel/members/route");
    const base = membersTable();
    db.tables.members = (query) =>
      query.op === "insert" ? { data: null, error: { code: "23505", message: "duplicate key" } } : base(query);

    const response = await POST(
      panelRequest("POST", "/api/panel/members", {
        name: "Rina",
        phone: MEMBER_PHONE,
        birthDate: "1990-05-01",
        waConsent: false,
        actor: kasir,
      })
    );

    expect(response.status).toBe(409);
    expect(await json(response)).toMatchObject({ ok: false, code: "member_exists", data: { memberId: MEMBER_ID } });
  });

  test.each([
    ["a birth date in the future", { birthDate: "2999-01-01" }],
    ["an impossible birth date", { birthDate: "1990-02-30" }],
    ["a missing birth date", { birthDate: undefined }],
    ["a 41-character name", { name: "x".repeat(41) }],
  ])("rejects %s", async (_label, change) => {
    const { POST } = await import("@/app/api/panel/members/route");

    const response = await POST(
      panelRequest("POST", "/api/panel/members", {
        name: "Rina",
        phone: "081234560000",
        birthDate: "1990-05-01",
        waConsent: false,
        actor: kasir,
        ...change,
      })
    );

    expect(response.status).toBe(400);
  });
});

describe("member profile", () => {
  test("GET returns the summary and the member's receipts", async () => {
    const { GET } = await import("@/app/api/panel/members/[id]/route");
    db.rpcs.list_panel_receipts = () => ({
      data: [{ receipt_key: "nota-9", stamp_ids: [STAMP_ID], created_at: "2026-12-14T03:00:00Z" }],
    });

    const response = await GET(panelRequest("GET", "/api/panel/members/" + MEMBER_ID), params({ id: MEMBER_ID }));

    expect(response.status).toBe(200);
    expect((await json(response)).data).toMatchObject({
      member: { id: MEMBER_ID },
      receipts: [{ receiptKey: "nota-9", stampIds: [STAMP_ID], createdAt: "2026-12-14T03:00:00Z" }],
    });
  });

  test("GET answers 404 for an unknown member", async () => {
    const { GET } = await import("@/app/api/panel/members/[id]/route");
    db.rpcs.get_member_summary = () => ({ data: { status: "not_found" } });

    const response = await GET(panelRequest("GET", "/api/panel/members/" + MEMBER_ID), params({ id: MEMBER_ID }));

    expect(response.status).toBe(404);
    expect((await json(response)).code).toBe("member_not_found");
  });

  test("PATCH records the cashier on the profile audit", async () => {
    const { PATCH } = await import("@/app/api/panel/members/[id]/route");
    db.rpcs.member_update_profile = () => ({ data: { status: "ok", fields: ["name"] } });

    const response = await PATCH(
      panelRequest("PATCH", "/api/panel/members/" + MEMBER_ID, {
        name: "Rina W",
        phone: "+62 812-3456-7890",
        birthDate: "1990-05-01",
        waConsent: true,
        actor: kasir,
      }),
      params({ id: MEMBER_ID })
    );

    expect(response.status).toBe(200);
    expect(rpcCalls("member_update_profile")[0].args).toEqual({
      p_member_id: MEMBER_ID,
      p_name: "Rina W",
      p_phone: MEMBER_PHONE,
      p_birth_date: "1990-05-01",
      p_wa_consent: true,
      p_changed_by: CASHIER_ID,
      p_changed_by_email: "panel:Sari",
      p_changed_by_role: "panel:kasir",
    });
  });

  test("PATCH reports a phone used by another member", async () => {
    const { PATCH } = await import("@/app/api/panel/members/[id]/route");
    db.rpcs.member_update_profile = () => ({ data: { status: "duplicate" } });

    const response = await PATCH(
      panelRequest("PATCH", "/api/panel/members/" + MEMBER_ID, {
        name: "Rina",
        phone: "081200000001",
        birthDate: "1990-05-01",
        waConsent: true,
        actor: kasir,
      }),
      params({ id: MEMBER_ID })
    );

    expect(response.status).toBe(409);
    expect((await json(response)).code).toBe("phone_taken");
  });

  test("rejects an id that is not a uuid", async () => {
    const { GET } = await import("@/app/api/panel/members/[id]/route");

    const response = await GET(panelRequest("GET", "/api/panel/members/abc"), params({ id: "abc" }));

    expect(response.status).toBe(400);
  });
});

describe("POST /api/panel/members/list", () => {
  test("pages 50 at a time by default", async () => {
    const { POST } = await import("@/app/api/panel/members/list/route");
    db.rpcs.list_admin_members = () => ({
      data: [
        {
          id: MEMBER_ID,
          name: "Rina",
          phone: MEMBER_PHONE,
          effective_tier: 1,
          stamp_count: 6,
          last_visit_at: null,
          created_at: "2026-01-01T00:00:00Z",
          next_milestone: 10,
          next_reward_name: "Treatment gratis",
          wa_consent: true,
          total_count: 120,
          page: 2,
        },
      ],
    });

    const response = await POST(panelRequest("POST", "/api/panel/members/list", { q: "rina", page: 2, tier: "1" }));

    expect(response.status).toBe(200);
    expect(rpcCalls("list_admin_members")[0].args).toMatchObject({ p_page: 2, p_page_size: 50, p_tier: 1 });
    expect((await json(response)).data).toMatchObject({ page: 2, pageSize: 50, total: 120, totalPages: 3 });
  });

  test("refuses more than 50 rows a page", async () => {
    const { POST } = await import("@/app/api/panel/members/list/route");

    const response = await POST(panelRequest("POST", "/api/panel/members/list", { pageSize: 51 }));

    expect(response.status).toBe(400);
    expect(rpcCalls("list_admin_members")).toHaveLength(0);
  });
});

describe("GET /api/panel/members/dashboard", () => {
  test("comes from one aggregate database call and maps levels, follow-up and today", async () => {
    const { GET } = await import("@/app/api/panel/members/dashboard/route");
    const followRow = {
      id: MEMBER_ID,
      name: "Rina",
      phone: MEMBER_PHONE,
      effective_tier: 1,
      stamp_count: 9,
      last_visit_at: null,
      created_at: "2026-01-01T00:00:00Z",
      next_milestone: 10,
      next_reward_name: "Totok gratis",
      wa_consent: true,
    };
    db.rpcs.panel_member_dashboard = () => ({
      data: {
        levels: { total: 10, by_tier: { "0": 1, "1": 2, "2": 3, "3": 4 } },
        follow_up: [
          { follow_up_group: "near", ...followRow },
          { follow_up_group: "frequent", ...followRow, id: TEST_MEMBER_ID },
        ],
        today: {
          stamps: 4,
          claims: 1,
          new_members: 2,
          new_member_list: [{ id: MEMBER_ID, name: "Rina", phone: MEMBER_PHONE, source: "cashier", created_at: "2026-12-14T03:00:00Z" }],
        },
      },
    });

    const response = await GET(panelRequest("GET", "/api/panel/members/dashboard"));

    expect(response.status).toBe(200);
    expect(rpcCalls("panel_member_dashboard")).toHaveLength(1);
    expect(rpcCalls("panel_member_dashboard")[0].args).toEqual({ p_near_limit: 8, p_frequent_limit: 5, p_new_member_limit: 20 });
    expect(db.calls.filter((call) => call.name !== "panel_member_dashboard")).toEqual([]);
    expect((await json(response)).data).toEqual({
      levels: { total: 10, byTier: { "0": 1, "1": 2, "2": 3, "3": 4 } },
      followUp: {
        nearReward: [expect.objectContaining({ id: MEMBER_ID, stampCount: 9, nextMilestone: 10 })],
        frequent: [expect.objectContaining({ id: TEST_MEMBER_ID })],
      },
      today: {
        stamps: 4,
        claims: 1,
        newMembers: 2,
        newMemberList: [{ id: MEMBER_ID, name: "Rina", phone: MEMBER_PHONE, source: "cashier", createdAt: "2026-12-14T03:00:00Z" }],
      },
    });
  });

  test("a database error is a 500", async () => {
    const { GET } = await import("@/app/api/panel/members/dashboard/route");
    db.rpcs.panel_member_dashboard = () => ({ error: { code: "42883" } });

    const response = await GET(panelRequest("GET", "/api/panel/members/dashboard"));

    expect(response.status).toBe(500);
  });
});

describe("POST /api/panel/members/{id}/stamps", () => {
  const path = "/api/panel/members/" + MEMBER_ID + "/stamps";

  test("stamps a whole receipt in one atomic call under the panel actor", async () => {
    const { POST } = await import("@/app/api/panel/members/[id]/stamps/route");
    db.rpcs.panel_add_stamps = () => ({
      data: {
        status: "ok",
        receipt_key: "nota-1",
        requested: 5,
        added: 5,
        capped: false,
        stamp_ids: ["s1", "s2", "s3", "s4", "s5"],
        count: 8,
        tier_before: 0,
        tier_after: 0,
        opened_rewards: ["Totok gratis"],
        reset_on: "2027-01-01",
        replayed: false,
      },
    });

    const response = await POST(
      panelRequest("POST", path, { serviceId: SERVICE_ID, count: 5, receiptKey: "nota-1", actor: kasir }),
      params({ id: MEMBER_ID })
    );

    expect(response.status).toBe(200);
    expect(rpcCalls("panel_add_stamps")[0].args).toEqual({
      p_member_id: MEMBER_ID,
      p_service_id: SERVICE_ID,
      p_actor_id: CASHIER_ID,
      p_count: 5,
      p_receipt_key: "nota-1",
    });
    expect((await json(response)).data).toMatchObject({
      receiptKey: "nota-1",
      added: 5,
      stampIds: ["s1", "s2", "s3", "s4", "s5"],
      count: 8,
      openedRewards: ["Totok gratis"],
      replayed: false,
      member: { id: MEMBER_ID },
    });
  });

  test.each([
    ["invalid_service", 422],
    ["receipt_conflict", 409],
    ["not_found", 404],
  ])("maps %s to a stable error", async (status, httpStatus) => {
    const { POST } = await import("@/app/api/panel/members/[id]/stamps/route");
    db.rpcs.panel_add_stamps = () => ({ data: { status } });

    const response = await POST(
      panelRequest("POST", path, { serviceId: SERVICE_ID, count: 1, receiptKey: "nota-2", actor: kasir }),
      params({ id: MEMBER_ID })
    );

    expect(response.status).toBe(httpStatus);
    expect((await json(response)).code).toBe(status === "not_found" ? "member_not_found" : status);
  });

  test.each([0, 31, 1.5])("rejects a count of %s", async (count) => {
    const { POST } = await import("@/app/api/panel/members/[id]/stamps/route");

    const response = await POST(
      panelRequest("POST", path, { serviceId: SERVICE_ID, count, receiptKey: "nota-3", actor: kasir }),
      params({ id: MEMBER_ID })
    );

    expect(response.status).toBe(400);
  });
});

describe("POST /api/panel/members/{id}/rewards/claim", () => {
  const path = "/api/panel/members/" + MEMBER_ID + "/rewards/claim";

  test("claims a reward under the panel actor", async () => {
    const { POST } = await import("@/app/api/panel/members/[id]/rewards/claim/route");
    db.rpcs.member_claim_reward_for_service = () => ({ data: { status: "ok", claim_id: CLAIM_ID, reward_name: "Totok gratis" } });

    const response = await POST(
      panelRequest("POST", path, { milestone: 5, expectedName: "Totok gratis", serviceName: "Totok", actor: kasir }),
      params({ id: MEMBER_ID })
    );

    expect(response.status).toBe(200);
    expect(rpcCalls("member_claim_reward_for_service")[0].args).toEqual({
      p_member_id: MEMBER_ID,
      p_milestone: 5,
      p_service_id: null,
      p_service_name: "Totok",
      p_admin_id: CASHIER_ID,
      p_expected_name: "Totok gratis",
    });
    expect((await json(response)).data).toMatchObject({ claimId: CLAIM_ID, rewardName: "Totok gratis" });
  });

  test("tells the cashier the reward was renamed", async () => {
    const { POST } = await import("@/app/api/panel/members/[id]/rewards/claim/route");
    db.rpcs.member_claim_reward_for_service = () => ({ data: { status: "reward_changed", reward_name: "Facial gratis" } });

    const response = await POST(
      panelRequest("POST", path, { milestone: 5, expectedName: "Totok gratis", actor: kasir }),
      params({ id: MEMBER_ID })
    );

    expect(response.status).toBe(409);
    expect(await json(response)).toMatchObject({ code: "reward_changed", data: { rewardName: "Facial gratis" } });
  });

  test("rejects a milestone that does not exist", async () => {
    const { POST } = await import("@/app/api/panel/members/[id]/rewards/claim/route");

    const response = await POST(
      panelRequest("POST", path, { milestone: 7, expectedName: "Totok gratis", actor: kasir }),
      params({ id: MEMBER_ID })
    );

    expect(response.status).toBe(400);
  });
});

describe("POST /api/panel/members/{id}/birthday/redeem", () => {
  test("maps already_redeemed to a stable error", async () => {
    const { POST } = await import("@/app/api/panel/members/[id]/birthday/redeem/route");
    db.rpcs.member_redeem_birthday_for_service = () => ({ data: { status: "already_redeemed" } });

    const response = await POST(
      panelRequest("POST", "/api/panel/members/" + MEMBER_ID + "/birthday/redeem", { actor: kasir }),
      params({ id: MEMBER_ID })
    );

    expect(response.status).toBe(409);
    expect((await json(response)).code).toBe("birthday_already_redeemed");
  });
});

describe("POST /api/panel/stamps/{id}/void", () => {
  const path = "/api/panel/stamps/" + STAMP_ID + "/void";

  beforeEach(() => {
    db.tables.member_stamps = () => ({ data: { id: STAMP_ID, member_id: MEMBER_ID } });
  });

  test("is admin only", async () => {
    const { POST } = await import("@/app/api/panel/stamps/[id]/void/route");

    const response = await POST(panelRequest("POST", path, { actor: kasir }), params({ id: STAMP_ID }));

    expect(response.status).toBe(403);
    expect((await json(response)).code).toBe("admin_required");
    expect(rpcCalls("member_void_stamp")).toHaveLength(0);
  });

  test("voids inside the 5-minute window", async () => {
    const { POST } = await import("@/app/api/panel/stamps/[id]/void/route");
    db.rpcs.member_void_stamp = () => ({ data: { status: "ok", member_id: MEMBER_ID } });

    const response = await POST(panelRequest("POST", path, { actor: admin }, asAdmin), params({ id: STAMP_ID }));

    expect(response.status).toBe(200);
    expect(rpcCalls("member_void_stamp")[0].args).toEqual({ p_stamp_id: STAMP_ID, p_admin_id: CASHIER_ID });
    expect((await json(response)).data).toMatchObject({ via: "void" });
  });

  test("after 5 minutes needs a reason", async () => {
    const { POST } = await import("@/app/api/panel/stamps/[id]/void/route");
    db.rpcs.member_void_stamp = () => ({ data: { status: "too_late" } });

    const response = await POST(panelRequest("POST", path, { actor: admin }, asAdmin), params({ id: STAMP_ID }));

    expect(response.status).toBe(422);
    expect((await json(response)).code).toBe("correction_reason_required");
    expect(rpcCalls("member_correct_void_stamp")).toHaveLength(0);
  });

  test("after 5 minutes goes through the correction with the reason and the admin's name", async () => {
    const { POST } = await import("@/app/api/panel/stamps/[id]/void/route");
    db.rpcs.member_void_stamp = () => ({ data: { status: "too_late" } });
    db.rpcs.member_correct_void_stamp = () => ({ data: { status: "ok", member_id: MEMBER_ID, count: 2 } });

    const response = await POST(
      panelRequest("POST", path, { actor: admin, reason: "Nota dibatalkan" }, asAdmin),
      params({ id: STAMP_ID })
    );

    expect(response.status).toBe(200);
    expect(rpcCalls("member_correct_void_stamp")[0].args).toEqual({
      p_stamp_id: STAMP_ID,
      p_confirm_claimed: false,
      p_reason: "Nota dibatalkan",
      p_changed_by: CASHIER_ID,
      p_changed_by_email: "panel:Wildan",
      p_changed_by_role: "panel:admin",
    });
    expect((await json(response)).data).toMatchObject({ via: "correction" });
  });

  test("asks to confirm when a claimed reward would be left uncovered", async () => {
    const { POST } = await import("@/app/api/panel/stamps/[id]/void/route");
    db.rpcs.member_void_stamp = () => ({ data: { status: "reward_claimed" } });
    db.rpcs.member_correct_void_stamp = () => ({
      data: { status: "needs_confirm_claimed", claims: [{ milestone: 5, reward_name: "Totok gratis" }] },
    });

    const response = await POST(
      panelRequest("POST", path, { actor: admin, reason: "Salah input" }, asAdmin),
      params({ id: STAMP_ID })
    );

    expect(response.status).toBe(409);
    expect(await json(response)).toMatchObject({
      code: "needs_confirm_claimed",
      data: { claims: [{ milestone: 5, rewardName: "Totok gratis" }] },
    });
  });
});

describe("POST /api/panel/claims/{id}/void", () => {
  const path = "/api/panel/claims/" + CLAIM_ID + "/void";

  beforeEach(() => {
    db.tables.member_reward_claims = () => ({ data: { id: CLAIM_ID, member_id: MEMBER_ID } });
  });

  test("is admin only", async () => {
    const { POST } = await import("@/app/api/panel/claims/[id]/void/route");

    const response = await POST(panelRequest("POST", path, { actor: kasir }), params({ id: CLAIM_ID }));

    expect(response.status).toBe(403);
  });

  test("refuses after 5 minutes because there is no claim correction", async () => {
    const { POST } = await import("@/app/api/panel/claims/[id]/void/route");
    db.rpcs.member_void_claim = () => ({ data: { status: "too_late" } });

    const response = await POST(panelRequest("POST", path, { actor: admin }, asAdmin), params({ id: CLAIM_ID }));

    expect(response.status).toBe(409);
    expect((await json(response)).code).toBe("claim_void_window_passed");
  });
});

describe("POST /api/panel/receipts/void", () => {
  const path = "/api/panel/receipts/void";

  beforeEach(() => {
    db.tables.member_visits = () => ({
      data: { member_id: MEMBER_ID, member_stamps: [{ id: "s2", visit_position: 2 }, { id: "s1", visit_position: 1 }] },
    });
  });

  test("a cashier can cancel a fresh receipt's stamps", async () => {
    const { POST } = await import("@/app/api/panel/receipts/void/route");
    db.rpcs.member_void_stamp = () => ({ data: { status: "ok", member_id: MEMBER_ID } });

    const response = await POST(panelRequest("POST", path, { receiptKey: "nota-1", actor: kasir }));

    expect(response.status).toBe(200);
    expect(rpcCalls("member_void_stamp").map((call) => (call.args as { p_stamp_id: string }).p_stamp_id)).toEqual([
      "s2",
      "s1",
    ]);
    expect((await json(response)).data).toMatchObject({
      receiptKey: "nota-1",
      stamps: [
        { stampId: "s2", status: "ok", via: "void" },
        { stampId: "s1", status: "ok", via: "void" },
      ],
    });
  });

  test("a cashier cannot cancel an old receipt", async () => {
    const { POST } = await import("@/app/api/panel/receipts/void/route");
    db.rpcs.member_void_stamp = () => ({ data: { status: "too_late" } });

    const response = await POST(panelRequest("POST", path, { receiptKey: "nota-1", actor: kasir, reason: "Batal" }));

    expect(response.status).toBe(403);
    expect((await json(response)).code).toBe("admin_required");
    expect(rpcCalls("member_correct_void_stamp")).toHaveLength(0);
  });

  test("an admin cancels an old receipt through the correction", async () => {
    const { POST } = await import("@/app/api/panel/receipts/void/route");
    db.rpcs.member_void_stamp = () => ({ data: { status: "too_late" } });
    db.rpcs.member_correct_void_stamp = () => ({ data: { status: "ok", member_id: MEMBER_ID } });

    const response = await POST(
      panelRequest("POST", path, { receiptKey: "nota-1", actor: admin, reason: "Nota dibatalkan" }, asAdmin)
    );

    expect(response.status).toBe(200);
    expect(rpcCalls("member_correct_void_stamp")).toHaveLength(2);
  });

  test("stamps already voided count as done, so a retry finishes the job", async () => {
    const { POST } = await import("@/app/api/panel/receipts/void/route");
    db.rpcs.member_void_stamp = (args) => ({
      data: { status: args.p_stamp_id === "s2" ? "already_voided" : "ok" },
    });

    const response = await POST(panelRequest("POST", path, { receiptKey: "nota-1", actor: kasir }));

    expect(response.status).toBe(200);
  });

  test("an unknown receipt is a 404", async () => {
    const { POST } = await import("@/app/api/panel/receipts/void/route");
    db.tables.member_visits = () => ({ data: null });

    const response = await POST(panelRequest("POST", path, { receiptKey: "nota-x", actor: admin }, asAdmin));

    expect(response.status).toBe(404);
    expect((await json(response)).code).toBe("receipt_not_found");
  });
});

describe("admin authority comes from the key, not the body", () => {
  const stampPath = "/api/panel/stamps/" + STAMP_ID + "/void";
  const claimPath = "/api/panel/claims/" + CLAIM_ID + "/void";

  beforeEach(() => {
    db.tables.member_stamps = () => ({ data: { id: STAMP_ID, member_id: MEMBER_ID } });
    db.tables.member_reward_claims = () => ({ data: { id: CLAIM_ID, member_id: MEMBER_ID } });
    db.tables.member_visits = () => ({
      data: { member_id: MEMBER_ID, member_stamps: [{ id: "s1", visit_position: 1 }] },
    });
    db.rpcs.member_void_stamp = () => ({ data: { status: "ok", member_id: MEMBER_ID } });
    db.rpcs.member_void_claim = () => ({ data: { status: "ok", member_id: MEMBER_ID } });
  });

  test("a full key claiming role admin cannot void a stamp", async () => {
    const { POST } = await import("@/app/api/panel/stamps/[id]/void/route");

    const response = await POST(panelRequest("POST", stampPath, { actor: { name: "Hacker", role: "owner" } }), params({ id: STAMP_ID }));

    expect(response.status).toBe(403);
    expect((await json(response)).code).toBe("admin_required");
    expect(rpcCalls("member_void_stamp")).toHaveLength(0);
  });

  test("a full key claiming role admin cannot void a claim", async () => {
    const { POST } = await import("@/app/api/panel/claims/[id]/void/route");

    const response = await POST(panelRequest("POST", claimPath, { actor: admin }), params({ id: CLAIM_ID }));

    expect(response.status).toBe(403);
    expect(rpcCalls("member_void_claim")).toHaveLength(0);
  });

  test("a full key claiming role admin cannot run a receipt correction", async () => {
    const { POST } = await import("@/app/api/panel/receipts/void/route");
    db.rpcs.member_void_stamp = () => ({ data: { status: "too_late" } });

    const response = await POST(
      panelRequest("POST", "/api/panel/receipts/void", { receiptKey: "nota-1", actor: admin, reason: "Batal" })
    );

    expect(response.status).toBe(403);
    expect((await json(response)).code).toBe("admin_required");
    expect(rpcCalls("member_correct_void_stamp")).toHaveLength(0);
  });

  test("an admin key voids whatever role the body names, and the role is only logged", async () => {
    const { POST } = await import("@/app/api/panel/stamps/[id]/void/route");

    const response = await POST(
      panelRequest("POST", stampPath, { actor: { name: "Wildan", role: "kasir" } }, asAdmin),
      params({ id: STAMP_ID })
    );

    expect(response.status).toBe(200);
    const audit = infoSpy.mock.calls.find((call: unknown[]) => call[0] === "[Admin Audit]");
    expect(JSON.parse(String(audit?.[1]))).toMatchObject({
      actorRole: "panel:kasir",
      details: { keyId: "panel-admin", scope: "admin" },
    });
  });

  test("an admin key can do cashier writes too", async () => {
    const { POST } = await import("@/app/api/panel/members/[id]/birthday/redeem/route");
    db.rpcs.member_redeem_birthday_for_service = () => ({ data: { status: "ok", redemption_id: "r-1", birthday_year: 2026 } });

    const response = await POST(
      panelRequest("POST", "/api/panel/members/" + MEMBER_ID + "/birthday/redeem", { actor: kasir }, asAdmin),
      params({ id: MEMBER_ID })
    );

    expect(response.status).toBe(200);
  });

  test("a staging key may run admin actions on the test member only", async () => {
    const { POST } = await import("@/app/api/panel/claims/[id]/void/route");
    const staging = { keyId: "panel-staging", secret: STAGING_SECRET };

    db.tables.member_reward_claims = () => ({ data: { id: CLAIM_ID, member_id: TEST_MEMBER_ID } });
    const onTest = await POST(panelRequest("POST", claimPath, { actor: kasir }, staging), params({ id: CLAIM_ID }));
    db.tables.member_reward_claims = () => ({ data: { id: CLAIM_ID, member_id: MEMBER_ID } });
    const onReal = await POST(panelRequest("POST", claimPath, { actor: kasir }, staging), params({ id: CLAIM_ID }));

    expect(onTest.status).toBe(200);
    expect(onReal.status).toBe(403);
    expect((await json(onReal)).code).toBe("staging_write_forbidden");
  });
});

describe("audit trail", () => {
  function audits() {
    return infoSpy.mock.calls
      .filter((call: unknown[]) => call[0] === "[Admin Audit]")
      .map((call: unknown[]) => JSON.parse(String(call[1])));
  }

  test("every authenticated read is audited with the key, never the member's phone or name", async () => {
    const { GET } = await import("@/app/api/panel/members/[id]/route");
    db.rpcs.list_panel_receipts = () => ({ data: [] });

    const response = await GET(panelRequest("GET", "/api/panel/members/" + MEMBER_ID), params({ id: MEMBER_ID }));

    expect(response.status).toBe(200);
    expect(audits()).toEqual([
      expect.objectContaining({
        actorId: null,
        actorEmail: "panel:panel-live",
        actorRole: null,
        action: "panel.member_detail",
        target: MEMBER_ID,
        details: expect.objectContaining({ keyId: "panel-live", scope: "full", result: "ok" }),
      }),
    ]);
    const logged = JSON.stringify(infoSpy.mock.calls);
    expect(logged).not.toContain(MEMBER_PHONE);
    expect(logged).not.toContain("Rina");
  });

  test("a read with no audit details is still audited", async () => {
    const { GET } = await import("@/app/api/panel/services/route");
    db.tables.services = () => ({ data: [] });

    await GET(panelRequest("GET", "/api/panel/services"));

    expect(audits()).toHaveLength(1);
    expect(audits()[0].details.result).toBe("ok");
  });

  test("an authenticated request refused before the handler is audited with its code", async () => {
    const { POST } = await import("@/app/api/panel/members/lookup/route");

    const response = await POST(panelRequest("POST", "/api/panel/members/lookup", undefined, { rawBody: "{not json" }));

    expect(response.status).toBe(400);
    expect(audits()).toEqual([
      expect.objectContaining({ action: "panel.member_lookup", details: expect.objectContaining({ result: "invalid_request" }) }),
    ]);
  });

  test("an unauthenticated request is not audited", async () => {
    const { GET } = await import("@/app/api/panel/services/route");

    await GET(panelRequest("GET", "/api/panel/services", undefined, { secret: "wrong-secret-but-long-enough-0000000000" }));

    expect(audits()).toHaveLength(0);
  });
});

describe("concurrent retries", () => {
  const path = "/api/panel/members/" + MEMBER_ID + "/birthday/redeem";

  test("two requests with the same Idempotency-Key at once write once and get the same answer", async () => {
    const { POST } = await import("@/app/api/panel/members/[id]/birthday/redeem/route");
    let redemptions = 0;
    db.rpcs.member_redeem_birthday_for_service = () => {
      redemptions += 1;
      return redemptions === 1
        ? { data: { status: "ok", redemption_id: "r-1", birthday_year: 2026 } }
        : { data: { status: "already_redeemed" } };
    };

    const [first, second] = await Promise.all([
      POST(panelRequest("POST", path, { actor: kasir }, { idempotencyKey: "ultah-1" }), params({ id: MEMBER_ID })),
      POST(panelRequest("POST", path, { actor: kasir }, { idempotencyKey: "ultah-1" }), params({ id: MEMBER_ID })),
    ]);

    expect(rpcCalls("member_redeem_birthday_for_service")).toHaveLength(1);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await json(second)).toEqual(await json(first));
    expect(second.headers.get("Idempotent-Replayed")).toBe("true");
  });

  test("a concurrent request with the same key and another body is refused", async () => {
    const { POST } = await import("@/app/api/panel/members/[id]/birthday/redeem/route");
    db.rpcs.member_redeem_birthday_for_service = () => ({ data: { status: "ok", redemption_id: "r-1", birthday_year: 2026 } });

    const [, second] = await Promise.all([
      POST(panelRequest("POST", path, { actor: kasir }, { idempotencyKey: "ultah-2" }), params({ id: MEMBER_ID })),
      POST(panelRequest("POST", path, { actor: kasir, serviceName: "Totok" }, { idempotencyKey: "ultah-2" }), params({ id: MEMBER_ID })),
    ]);

    expect(second.status).toBe(409);
    expect((await json(second)).code).toBe("idempotency_key_reused");
    expect(rpcCalls("member_redeem_birthday_for_service")).toHaveLength(1);
  });
});

describe("streamed body limit", () => {
  test("stops reading a chunked body as soon as it passes 32 KB", async () => {
    const { POST } = await import("@/app/api/panel/members/lookup/route");
    let pulled = 0;
    const chunk = new TextEncoder().encode("x".repeat(8 * 1024));
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += chunk.byteLength;
        if (pulled > 1024 * 1024) controller.close();
        else controller.enqueue(chunk);
      },
    });
    const request = new Request("https://voucher.kalanaraspa.com/api/panel/members/lookup", {
      method: "POST",
      headers: sign("POST", "/api/panel/members/lookup", ""),
      body: stream,
      duplex: "half",
    } as RequestInit);

    const response = await POST(request);

    expect(response.status).toBe(413);
    expect(pulled).toBeLessThan(128 * 1024);
  });
});

describe("receipt void retries", () => {
  test("a partial failure is not cached, so the same request can finish the job later", async () => {
    const { POST } = await import("@/app/api/panel/receipts/void/route");
    db.tables.member_visits = () => ({
      data: { member_id: MEMBER_ID, member_stamps: [{ id: "s2", visit_position: 2 }, { id: "s1", visit_position: 1 }] },
    });
    db.rpcs.member_void_stamp = (args) => ({ data: { status: args.p_stamp_id === "s2" ? "ok" : "too_late" } });
    const body = { receiptKey: "nota-1", actor: kasir };

    const first = await POST(panelRequest("POST", "/api/panel/receipts/void", body, { idempotencyKey: "batal-1" }));
    expect(first.status).toBe(403);

    db.rpcs.member_void_stamp = (args) => ({ data: { status: args.p_stamp_id === "s2" ? "already_voided" : "ok" } });
    const second = await POST(panelRequest("POST", "/api/panel/receipts/void", body, { idempotencyKey: "batal-1" }));

    expect(second.status).toBe(200);
    expect(second.headers.get("Idempotent-Replayed")).toBeNull();
  });

  test("after a partial failure the same key may carry the reason", async () => {
    const { POST } = await import("@/app/api/panel/receipts/void/route");
    db.tables.member_visits = () => ({
      data: { member_id: MEMBER_ID, member_stamps: [{ id: "s1", visit_position: 1 }] },
    });
    db.rpcs.member_void_stamp = () => ({ data: { status: "too_late" } });
    db.rpcs.member_correct_void_stamp = () => ({ data: { status: "ok", member_id: MEMBER_ID } });

    const first = await POST(
      panelRequest("POST", "/api/panel/receipts/void", { receiptKey: "nota-1", actor: admin }, { ...asAdmin, idempotencyKey: "batal-2" })
    );
    expect((await json(first)).code).toBe("correction_reason_required");

    const second = await POST(
      panelRequest(
        "POST",
        "/api/panel/receipts/void",
        { receiptKey: "nota-1", actor: admin, reason: "Nota dibatalkan" },
        { ...asAdmin, idempotencyKey: "batal-2" }
      )
    );

    expect(second.status).toBe(200);
  });
});

describe("member list paging edges", () => {
  test("never advertises more pages than a request may ask for", async () => {
    const { POST } = await import("@/app/api/panel/members/list/route");
    db.rpcs.list_admin_members = () => ({ data: [{ id: MEMBER_ID, name: "Rina", phone: MEMBER_PHONE, total_count: 600_000, page: 1 }] });

    const response = await POST(panelRequest("POST", "/api/panel/members/list", { page: 1 }));

    expect((await json(response)).data).toMatchObject({ total: 600_000, totalPages: 10_000 });
  });

  test("an empty result reports page 1 of 1, not the page that was asked for", async () => {
    const { POST } = await import("@/app/api/panel/members/list/route");
    db.rpcs.list_admin_members = () => ({ data: [] });

    const response = await POST(panelRequest("POST", "/api/panel/members/list", { q: "zzz", page: 2 }));

    expect((await json(response)).data).toMatchObject({ members: [], page: 1, total: 0, totalPages: 1 });
  });

  test("the audit line never carries the search text", async () => {
    const { POST } = await import("@/app/api/panel/members/list/route");
    db.rpcs.list_admin_members = () => ({ data: [] });

    await POST(panelRequest("POST", "/api/panel/members/list", { q: "0812345" }));

    expect(JSON.stringify(infoSpy.mock.calls)).not.toContain("0812345");
  });
});

describe("register unique violations", () => {
  test("a unique violation that is not the phone is a server error, not member_exists", async () => {
    const { POST } = await import("@/app/api/panel/members/route");
    db.tables.members = (query) =>
      query.op === "insert" ? { data: null, error: { code: "23505", message: "members_member_code_key" } } : { data: null };

    const response = await POST(
      panelRequest("POST", "/api/panel/members", {
        name: "Rina",
        phone: "081211112222",
        birthDate: "1990-05-01",
        waConsent: true,
        actor: kasir,
      })
    );

    expect(response.status).toBe(500);
    expect((await json(response)).code).toBe("server_error");
  });
});

describe("claim and birthday retries that miss the replay cache", () => {
  const claimPath = "/api/panel/members/" + MEMBER_ID + "/rewards/claim";
  const birthdayPath = "/api/panel/members/" + MEMBER_ID + "/birthday/redeem";
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

  function existingClaim(overrides: Record<string, unknown> = {}) {
    return {
      id: CLAIM_ID,
      reward_name: "Totok gratis",
      service_name: "Totok",
      claimed_by: CASHIER_ID,
      claimed_at: minutesAgo(1),
      ...overrides,
    };
  }

  test("a claim the panel just made returns the existing claim as success", async () => {
    const { POST } = await import("@/app/api/panel/members/[id]/rewards/claim/route");
    db.rpcs.member_claim_reward_for_service = () => ({ data: { status: "already_claimed" } });
    db.tables.member_reward_claims = () => ({ data: existingClaim() });

    const response = await POST(
      panelRequest("POST", claimPath, { milestone: 5, expectedName: "Totok gratis", serviceName: "Totok", actor: kasir }),
      params({ id: MEMBER_ID })
    );

    expect(response.status).toBe(200);
    expect((await json(response)).data).toMatchObject({
      claimId: CLAIM_ID,
      rewardName: "Totok gratis",
      replayed: true,
      member: { id: MEMBER_ID },
    });
  });

  test.each([
    ["claimed by the voucher admin", { claimed_by: "0b0b0b0b-0000-4000-8000-000000000002" }],
    ["claimed more than 10 minutes ago", { claimed_at: new Date(Date.now() - 11 * 60_000).toISOString() }],
    ["claimed for another service", { service_name: "Facial" }],
  ])("a claim %s stays reward_already_claimed", async (_label, overrides) => {
    const { POST } = await import("@/app/api/panel/members/[id]/rewards/claim/route");
    db.rpcs.member_claim_reward_for_service = () => ({ data: { status: "already_claimed" } });
    db.tables.member_reward_claims = () => ({ data: existingClaim(overrides) });

    const response = await POST(
      panelRequest("POST", claimPath, { milestone: 5, expectedName: "Totok gratis", serviceName: "Totok", actor: kasir }),
      params({ id: MEMBER_ID })
    );

    expect(response.status).toBe(409);
    expect((await json(response)).code).toBe("reward_already_claimed");
  });

  test("a birthday discount the panel just redeemed returns the existing redemption as success", async () => {
    const { POST } = await import("@/app/api/panel/members/[id]/birthday/redeem/route");
    db.rpcs.member_redeem_birthday_for_service = () => ({ data: { status: "already_redeemed" } });
    db.tables.member_birthday_redemptions = () => ({
      data: { id: "r-1", birthday_year: 2026, service_name: null, redeemed_by: CASHIER_ID, redeemed_at: minutesAgo(2) },
    });

    const response = await POST(panelRequest("POST", birthdayPath, { actor: kasir }), params({ id: MEMBER_ID }));

    expect(response.status).toBe(200);
    expect((await json(response)).data).toMatchObject({ redemptionId: "r-1", birthdayYear: 2026, replayed: true });
  });

  test("a birthday discount redeemed by someone else stays birthday_already_redeemed", async () => {
    const { POST } = await import("@/app/api/panel/members/[id]/birthday/redeem/route");
    db.rpcs.member_redeem_birthday_for_service = () => ({ data: { status: "already_redeemed" } });
    db.tables.member_birthday_redemptions = () => ({
      data: { id: "r-1", birthday_year: 2026, service_name: null, redeemed_by: "0b0b0b0b-0000-4000-8000-000000000002", redeemed_at: minutesAgo(2) },
    });

    const response = await POST(panelRequest("POST", birthdayPath, { actor: kasir }), params({ id: MEMBER_ID }));

    expect(response.status).toBe(409);
  });
});

describe("per-cashier actors", () => {
  const path = "/api/panel/members/" + MEMBER_ID + "/birthday/redeem";

  async function redeem(actor = kasir, idempotencyKey?: string) {
    const { POST } = await import("@/app/api/panel/members/[id]/birthday/redeem/route");
    return POST(panelRequest("POST", path, { actor }, { idempotencyKey }), params({ id: MEMBER_ID }));
  }

  beforeEach(() => {
    db.rpcs.member_redeem_birthday_for_service = () => ({ data: { status: "ok", redemption_id: "r-1" } });
  });

  test("resolves the cashier once and reuses the id", async () => {
    await redeem();
    await redeem({ name: "sari", role: "kasir" });

    expect(rpcCalls("ensure_panel_actor").map((call) => call.args)).toEqual([
      { p_panel_id: PANEL_ID, p_name: "Sari", p_role: "kasir" },
    ]);
    expect(rpcCalls("member_redeem_birthday_for_service")[1].args).toMatchObject({ p_admin_id: CASHIER_ID });
  });

  test("asks again for another cashier or a changed role", async () => {
    await redeem();
    await redeem({ name: "Budi", role: "kasir" });
    await redeem({ name: "Sari", role: "admin" });
    expect(rpcCalls("ensure_panel_actor")).toHaveLength(3);
  });

  test("reads resolve no actor", async () => {
    const { GET } = await import("@/app/api/panel/services/route");
    await GET(panelRequest("GET", "/api/panel/services"));
    expect(rpcCalls("ensure_panel_actor")).toHaveLength(0);
  });

  test("still needs PANEL_ACTOR_ID", async () => {
    vi.stubEnv("PANEL_ACTOR_ID", "");
    const response = await redeem();
    expect(response.status).toBe(503);
    expect(db.calls).toHaveLength(0);
  });

  test("a failed lookup is service_unavailable and the same key can retry", async () => {
    db.rpcs.ensure_panel_actor = () => ({ error: { code: "XX000" } });
    const failed = await redeem(kasir, "retry-1");
    expect(failed.status).toBe(503);
    expect((await json(failed)).code).toBe("service_unavailable");
    expect(rpcCalls("member_redeem_birthday_for_service")).toHaveLength(0);

    db.rpcs.ensure_panel_actor = () => ({ data: CASHIER_ID });
    expect((await redeem(kasir, "retry-1")).status).toBe(200);
  });

  test("a retry still matches a row written under the shared panel id", async () => {
    db.rpcs.member_redeem_birthday_for_service = () => ({ data: { status: "already_redeemed" } });
    db.tables.member_birthday_redemptions = () => ({
      data: { id: "r-1", birthday_year: 2026, service_name: null, redeemed_by: PANEL_ID, redeemed_at: new Date(Date.now() - 60_000).toISOString() },
    });
    expect((await json(await redeem())).data).toMatchObject({ redemptionId: "r-1", replayed: true });
  });
});

describe("serviceId on claims and birthday discounts", () => {
  const claimPath = "/api/panel/members/" + MEMBER_ID + "/rewards/claim";
  const birthdayPath = "/api/panel/members/" + MEMBER_ID + "/birthday/redeem";
  const claim = { milestone: 5, expectedName: "Totok gratis", actor: kasir };

  async function post(kind: "claim" | "birthday", body: Record<string, unknown>) {
    const { POST } =
      kind === "claim"
        ? await import("@/app/api/panel/members/[id]/rewards/claim/route")
        : await import("@/app/api/panel/members/[id]/birthday/redeem/route");
    return POST(panelRequest("POST", kind === "claim" ? claimPath : birthdayPath, body), params({ id: MEMBER_ID }));
  }

  test("passes the service id to the database", async () => {
    db.rpcs.member_claim_reward_for_service = () => ({ data: { status: "ok", claim_id: CLAIM_ID } });
    db.rpcs.member_redeem_birthday_for_service = () => ({ data: { status: "ok", redemption_id: "r-1" } });

    expect((await post("claim", { ...claim, serviceId: SERVICE_ID })).status).toBe(200);
    expect((await post("birthday", { actor: kasir, serviceId: SERVICE_ID, serviceName: "Totok" })).status).toBe(200);

    expect(rpcCalls("member_claim_reward_for_service")[0].args).toMatchObject({ p_service_id: SERVICE_ID, p_service_name: null });
    expect(rpcCalls("member_redeem_birthday_for_service")[0].args).toEqual({
      p_member_id: MEMBER_ID,
      p_service_id: SERVICE_ID,
      p_service_name: "Totok",
      p_admin_id: CASHIER_ID,
    });
  });

  test("maps an unknown or inactive service and refuses a malformed id", async () => {
    db.rpcs.member_claim_reward_for_service = () => ({ data: { status: "invalid_service" } });
    db.rpcs.member_redeem_birthday_for_service = () => ({ data: { status: "invalid_service" } });

    for (const response of [
      await post("claim", { ...claim, serviceId: SERVICE_ID }),
      await post("birthday", { actor: kasir, serviceId: SERVICE_ID }),
    ]) {
      expect(response.status).toBe(422);
      expect((await json(response)).code).toBe("invalid_service");
    }
    expect((await post("claim", { ...claim, serviceId: "totok" })).status).toBe(400);
  });

  test("a retry matches the stored claim by service id", async () => {
    db.rpcs.member_claim_reward_for_service = () => ({ data: { status: "already_claimed" } });
    db.tables.member_reward_claims = () => ({
      data: {
        id: CLAIM_ID,
        reward_name: "Totok gratis",
        service_id: SERVICE_ID,
        service_name: "Totok",
        claimed_by: CASHIER_ID,
        claimed_at: new Date(Date.now() - 60_000).toISOString(),
      },
    });

    expect((await json(await post("claim", { ...claim, serviceId: SERVICE_ID }))).data).toMatchObject({ replayed: true });
    expect((await post("claim", { ...claim, serviceId: STAMP_ID })).status).toBe(409);
  });
});

describe("minimum member age", () => {
  const yearsAgo = (years: number) => `${new Date().getUTCFullYear() - years}-01-01`;
  const body = { name: "Rina", phone: "081234560000", birthDate: yearsAgo(8), waConsent: false, actor: kasir };

  async function register(over: Record<string, unknown> = {}) {
    const { POST } = await import("@/app/api/panel/members/route");
    return POST(panelRequest("POST", "/api/panel/members", { ...body, ...over }));
  }
  async function edit(over: Record<string, unknown> = {}) {
    const { PATCH } = await import("@/app/api/panel/members/[id]/route");
    return PATCH(panelRequest("PATCH", "/api/panel/members/" + MEMBER_ID, { ...body, ...over }), params({ id: MEMBER_ID }));
  }

  test("refuses a member under 12 by default", async () => {
    const response = await register();
    expect(response.status).toBe(400);
    expect(await json(response)).toEqual({
      ok: false,
      code: "invalid_request",
      message: "Usia member minimal 12 tahun. Cek lagi tanggal lahirnya.",
      data: { reason: "member_too_young", minAge: 12 },
    });
    expect(db.calls.some((call) => (call.args as QueryRecord)?.op === "insert")).toBe(false);
  });

  test("follows app_settings", async () => {
    db.tables.app_settings = () => ({ data: { member_min_age_years: 7 } });
    expect((await register()).status).toBe(200);
  });

  test("maps the database error on register and edit", async () => {
    const error = { code: "23514", message: "member_too_young", details: "Minimum age is 15 years." };
    db.tables.members = () => ({ error });
    expect((await json(await register({ birthDate: "1990-01-01" }))).data).toEqual({ reason: "member_too_young", minAge: 15 });

    db.tables.members = membersTable();
    db.rpcs.member_update_profile = () => ({ error: { code: "23514", message: "invalid_birth_date" } });
    const response = await edit({ birthDate: "1990-01-01" });
    expect(response.status).toBe(400);
    expect((await json(response)).data).toMatchObject({ reason: "invalid_birth_date" });
  });

  test("an edit is checked only when the birth date changes", async () => {
    db.rpcs.member_update_profile = () => ({ data: { status: "ok", fields: ["name"] } });
    db.tables.members = () => ({ data: { id: MEMBER_ID, phone: MEMBER_PHONE, birth_date: yearsAgo(8) } });

    expect((await edit()).status).toBe(200);
    expect((await edit({ birthDate: yearsAgo(9) })).status).toBe(400);
    expect(rpcCalls("member_update_profile")).toHaveLength(1);
  });
});

describe("receipts and levels", () => {
  test("lists receipts through list_panel_receipts and names the level from member_tiers", async () => {
    const { GET } = await import("@/app/api/panel/members/[id]/route");
    db.rpcs.list_panel_receipts = () => ({ data: [] });
    db.tables.member_tiers = () => ({
      data: [{ tier: 0, name: "Sahabat", min_stamps: 0, benefit_label: "teh gratis" }],
    });

    const response = await GET(panelRequest("GET", "/api/panel/members/" + MEMBER_ID), params({ id: MEMBER_ID }));
    const { member } = (await json(response)).data as { member: Record<string, unknown> };

    expect(rpcCalls("list_panel_receipts")[0].args).toEqual({ p_member_id: MEMBER_ID, p_limit: 100 });
    expect(member).toMatchObject({ tierName: "Sahabat", benefitLabel: "teh gratis" });
    expect(member).not.toHaveProperty("tiers");
  });
});
