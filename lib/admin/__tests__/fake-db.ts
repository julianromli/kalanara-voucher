import { vi } from "vitest";

type Result = { data?: unknown; error?: unknown; count?: number | null };
export interface FakeQuery {
  table: string;
  calls: [string, ...unknown[]][];
}

const METHODS = ["select", "update", "eq", "in", "is", "not", "or", "order", "range", "limit", "single", "maybeSingle"];

/** A chainable stand-in for the Supabase client that records every call. */
export function createFakeDb(results: Record<string, Result> = {}) {
  const queries: FakeQuery[] = [];
  const builder = (table: string) => {
    const query: FakeQuery = { table, calls: [] };
    queries.push(query);
    const chain: Record<string, unknown> = {
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
        Promise.resolve({ data: null, error: null, ...results[table] }).then(resolve, reject),
    };
    for (const method of METHODS) {
      chain[method] = (...args: unknown[]) => {
        query.calls.push([method, ...args]);
        return chain;
      };
    }
    return chain;
  };
  const rpc = vi.fn<(name: string, args?: unknown) => Record<string, unknown>>((name) =>
    builder(`rpc:${name}`),
  );
  const from = vi.fn(builder);
  return {
    results,
    queries,
    rpc,
    from,
    callsFor: (table: string) => queries.find((query) => query.table === table)?.calls ?? [],
  };
}
