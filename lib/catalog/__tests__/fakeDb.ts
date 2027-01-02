import { compareAtPrice, totalSessions } from "@/lib/catalog/pricing";

/* Minimal in-memory stand-in for the catalog tables, for tests only. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;
type DbError = { message: string; code?: string };

export const CATEGORY: Row = {
  id: "cat-1",
  slug: "massage",
  name: "Massage",
  sort_order: 1,
  is_active: true,
  created_at: "2026-03-20T00:00:00.000Z",
  updated_at: "2026-03-20T00:00:00.000Z",
};

export function serviceRow(overrides: Row = {}): Row {
  return {
    id: "s1",
    name: "Balinese Massage",
    description: "Relaksasi.",
    duration: 90,
    price: 500000,
    base_price: 500000,
    list_price: null,
    kind: "single",
    category: "MASSAGE",
    category_id: "cat-1",
    location_id: null,
    active_promotion_id: null,
    image_url: "https://images.unsplash.com/photo-1",
    is_active: true,
    scalev_product_id: null,
    scalev_variant_id: null,
    scalev_variant_unique_id: null,
    scalev_sync_status: null,
    scalev_last_synced_at: null,
    created_at: "2026-03-20T00:00:00.000Z",
    updated_at: "2026-03-20T00:00:00.000Z",
    ...overrides,
  };
}

export function createFakeDb(seed: Record<string, Row[]> = {}) {
  const tables: Record<string, Row[]> = {
    services: [],
    service_categories: [{ ...CATEGORY }],
    service_components: [],
    service_locations: [],
    promotions: [],
    promotion_prices: [],
    site_settings: [],
    testimonials: [],
    ...structuredClone(seed),
  };
  const calls: { table: string; op: string; select?: string; payload?: Row }[] = [];
  const failures: Record<string, DbError> = {};
  const rpcCalls: { fn: string; args: Row }[] = [];
  let seq = 0;

  const catalog = (): Row[] =>
    tables.services.map((s) => {
      const best = tables.promotion_prices
        .filter((p) => p.service_id === s.id && p.sale_price < s.base_price)
        .map((p): Row => ({ ...p, promo: tables.promotions.find((x) => x.id === p.promotion_id)! }))
        .filter((p) => p.promo.is_active && Date.parse(p.promo.starts_at) <= Date.now() && Date.now() < Date.parse(p.promo.ends_at))
        .sort((a, b) => a.sale_price - b.sale_price)[0];
      const price = best?.sale_price ?? s.base_price;
      const parts = tables.service_components.filter((c) => c.bundle_id === s.id) as { quantity: number }[];
      return {
        ...s,
        price,
        compare_at_price: compareAtPrice(price, s.base_price, s.list_price),
        promotion_id: best?.promo.id ?? null,
        promotion_name: best?.promo.name ?? null,
        promotion_ends_at: best?.promo.ends_at ?? null,
        category_name: tables.service_categories.find((c) => c.id === s.category_id)?.name,
        location_name: tables.service_locations.find((l) => l.id === s.location_id)?.name ?? null,
        session_count: totalSessions(parts) || 1,
      };
    });

  const expand = (table: string, row: Row, select = ""): Row => {
    if (table === "services" && select.includes("category_relation")) {
      const rest = { ...row };
      delete rest.category;
      return {
        ...rest,
        category_relation: tables.service_categories.find((c) => c.id === row.category_id) ?? null,
        components: tables.service_components
          .filter((c) => c.bundle_id === row.id)
          .map((c) => ({ ...c, treatment: tables.services.find((t) => t.id === c.component_id) ?? null })),
      };
    }
    if (table === "promotions" && select.includes("prices:")) {
      return {
        ...row,
        prices: tables.promotion_prices
          .filter((p) => p.promotion_id === row.id)
          .map(({ service_id, sale_price }) => ({ service_id, sale_price })),
      };
    }
    return { ...row };
  };

  function from(table: string) {
    const call: (typeof calls)[number] = { table, op: "select" };
    const filters: ((row: Row) => boolean)[] = [];
    let mode: "many" | "one" | "maybe" = "many";
    let head = false;

    const run = () => {
      calls.push(call);
      const error = failures[`${table}.${call.op}`];
      if (error) return { data: null, error, count: null };
      const source = table === "service_catalog" ? catalog() : tables[table];
      let rows = source.filter((row) => filters.every((f) => f(row)));
      if (call.op === "insert") {
        const row = { ...(table === "services" ? serviceRow() : {}), id: `new-${++seq}`, ...call.payload };
        source.push(row);
        rows = [row];
      } else if (call.op === "update") {
        rows.forEach((row) => Object.assign(row, call.payload));
      } else if (call.op === "delete") {
        tables[table] = source.filter((row) => !rows.includes(row));
      }
      if (head) return { data: null, error: null, count: rows.length };
      const data = rows.map((row) => expand(table, row, call.select));
      if (mode === "many") return { data, error: null };
      if (!data[0] && mode === "one") return { data: null, error: { message: "no rows", code: "PGRST116" } };
      return { data: data[0] ?? null, error: null };
    };

    const query = {
      select(select?: string, options?: { head?: boolean }) {
        call.select = select;
        head = Boolean(options?.head);
        return query;
      },
      insert(payload: Row) {
        Object.assign(call, { op: "insert", payload });
        return query;
      },
      update(payload: Row) {
        Object.assign(call, { op: "update", payload });
        return query;
      },
      delete() {
        call.op = "delete";
        return query;
      },
      eq(column: string, value: unknown) {
        filters.push((row) => row[column] === value);
        return query;
      },
      in(column: string, values: unknown[]) {
        filters.push((row) => values.includes(row[column]));
        return query;
      },
      order: () => query,
      single() {
        mode = "one";
        return query;
      },
      maybeSingle() {
        mode = "maybe";
        return query;
      },
      then<T>(resolve: (value: ReturnType<typeof run>) => T, reject?: (reason: unknown) => T) {
        return Promise.resolve().then(run).then(resolve, reject);
      },
    };
    return query;
  }

  async function rpc(fn: string, args: Row) {
    rpcCalls.push({ fn, args });
    const error = failures[`rpc.${fn}`];
    if (error) return { data: null, error };
    if (fn === "save_service_components") {
      tables.service_components = [
        ...tables.service_components.filter((c) => c.bundle_id !== args.p_service_id),
        ...args.p_components.map((c: Row, i: number) => ({ ...c, id: `c${i}`, bundle_id: args.p_service_id, sort_order: i })),
      ];
      tables.services.find((s) => s.id === args.p_service_id)!.kind = args.p_components.length ? "bundle" : "single";
      return { data: null, error: null };
    }
    const id = args.p_id ?? `promo-${++seq}`;
    tables.promotions = [
      ...tables.promotions.filter((p) => p.id !== id),
      { id, name: args.p_name, starts_at: args.p_starts_at, ends_at: args.p_ends_at, is_active: args.p_is_active },
    ];
    tables.promotion_prices = [
      ...tables.promotion_prices.filter((p) => p.promotion_id !== id),
      ...args.p_prices.map((p: Row) => ({ ...p, promotion_id: id })),
    ];
    return { data: id, error: null };
  }

  return { tables, calls, failures, rpcCalls, client: { from, rpc } };
}

export type FakeDb = ReturnType<typeof createFakeDb>;

export function runningPromotion(serviceId = "s1", salePrice = 400000) {
  return {
    promotions: [
      {
        id: "p1",
        name: "Flash Sale 1.1",
        starts_at: new Date(Date.now() - 3_600_000).toISOString(),
        ends_at: new Date(Date.now() + 3_600_000).toISOString(),
        is_active: true,
      },
    ],
    promotion_prices: [{ promotion_id: "p1", service_id: serviceId, sale_price: salePrice }],
  };
}
