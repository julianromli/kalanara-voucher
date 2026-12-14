// @vitest-environment node
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

// scripts/test-panel-migration-local.sh drops and recreates a database, so it
// must only ever reach a throwaway local Postgres. These tests run the script
// with a fake psql on PATH that records every call and never connects.

const SCRIPT = join(process.cwd(), "scripts/test-panel-migration-local.sh");

function run(env: Record<string, string>, failOn?: string) {
  const dir = mkdtempSync(join(tmpdir(), "panel-mig-"));
  const log = join(dir, "psql.log");
  writeFileSync(
    join(dir, "psql"),
    [
      "#!/usr/bin/env bash",
      'echo "$*" >> "' + log + '"',
      'if [[ " $* " == *" -f - "* ]]; then cat >> "' + log + '.stdin"; fi',
      failOn ? 'case "$*" in *' + failOn + '*) echo "boom" >&2; exit 3 ;; esac' : "",
      "exit 0",
    ].join("\n")
  );
  chmodSync(join(dir, "psql"), 0o755);
  const result = spawnSync("bash", [SCRIPT], {
    encoding: "utf8",
    env: { PATH: dir + ":/usr/bin:/bin", HOME: dir, ...env } as unknown as NodeJS.ProcessEnv,
  });
  const calls = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean) : [];
  const stdin = existsSync(log + ".stdin") ? readFileSync(log + ".stdin", "utf8") : "";
  return { status: result.status, stderr: result.stderr, stdout: result.stdout, calls, stdin };
}

describe("test-panel-migration-local.sh connection guard", () => {
  test.each([
    ["a remote PGHOST", { PGHOST: "db.example.com" }],
    ["a Supabase PGHOST", { PGHOST: "db.abcd.supabase.co" }],
    ["a remote host in a PGHOST list", { PGHOST: "localhost,db.example.com" }],
    ["PGHOSTADDR", { PGHOSTADDR: "10.1.2.3" }],
    ["PGSERVICE", { PGSERVICE: "prod" }],
    ["a remote DATABASE_URL", { DATABASE_URL: "postgres://u:p@db.example.com:5432/x" }],
    ["a conninfo string as TEST_DB", { TEST_DB: "host=db.example.com dbname=x" }],
  ])("refuses %s before calling psql", (_label, env) => {
    const result = run(env);

    expect(result.status).not.toBe(0);
    expect(result.calls).toEqual([]);
  });

  test.each([
    ["a Unix socket dir", { PGHOST: "/tmp/pgsock" }],
    ["localhost", { PGHOST: "localhost" }],
    ["127.0.0.1", { PGHOST: "127.0.0.1" }],
    ["no PGHOST (default socket)", {}],
  ])("runs against %s", (_label, env) => {
    const result = run(env);

    expect(result.status).toBe(0);
    expect(result.calls.length).toBeGreaterThan(0);
  });
});

describe("test-panel-migration-local.sh migration loop", () => {
  test("never runs the skipped migrations", () => {
    const result = run({ PGHOST: "/tmp/pgsock" });

    expect(result.status).toBe(0);
    const ran = result.calls.join("\n");
    expect(ran).not.toMatch(/006_services_storage\.sql/);
    expect(ran).not.toMatch(/034_/);
    expect(ran).toMatch(/043_panel_stamp_receipts\.sql/);
    expect(result.stdout).toMatch(/skipped .*006_services_storage\.sql/);
  });

  test("runs 003 without its invalid CREATE POLICY IF NOT EXISTS statement only", () => {
    const result = run({ PGHOST: "/tmp/pgsock" });

    expect(result.stdin).toContain("ADD COLUMN IF NOT EXISTS midtrans_order_id");
    expect(result.stdin).not.toContain("CREATE POLICY IF NOT EXISTS");
    expect(result.stdin).not.toContain("orders_anon_update");
  });

  test("runs every panel SQL contract test", () => {
    const result = run({ PGHOST: "/tmp/pgsock" });
    const ran = result.calls.join("\n");

    expect(ran).toMatch(/panel-stamp-receipts\.test\.sql/);
    expect(ran).toMatch(/panel-dashboard\.test\.sql/);
  });

  test("stops on an error in any migration it runs", () => {
    const result = run({ PGHOST: "/tmp/pgsock" }, "010_");

    expect(result.status).not.toBe(0);
    expect(result.stdout + result.stderr).toMatch(/FAILED: 010_/);
  });
});
