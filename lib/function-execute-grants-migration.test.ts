import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

const migrationPath = join(
  process.cwd(),
  "lib/supabase/migrations/041_revoke_public_execute_on_helper_functions.sql",
);

function readMigration() {
  return readFileSync(migrationPath, "utf8");
}

describe("helper function EXECUTE grants migration", () => {
  test.each(["generate_voucher_code", "heartbeat"])(
    "%s is no longer callable by PUBLIC, anon, or authenticated",
    (fn) => {
      const sql = readMigration();
      expect(sql).toMatch(
        new RegExp(
          `revoke execute on function public\\.${fn}\\(\\)\\s+from public, anon, authenticated`,
          "i",
        ),
      );
      expect(sql).toMatch(
        new RegExp(`grant execute on function public\\.${fn}\\(\\)\\s+to service_role`, "i"),
      );
    },
  );

  test("can_manage_crm stays callable by authenticated for the CRM RLS policies", () => {
    const sql = readMigration();
    expect(sql).toMatch(
      /revoke execute on function public\.can_manage_crm\(\)\s+from public, anon;/i,
    );
    expect(sql).toMatch(
      /grant execute on function public\.can_manage_crm\(\)\s+to authenticated, service_role/i,
    );
    expect(sql).not.toMatch(/can_manage_crm\(\)\s+from public, anon, authenticated/i);
  });

  test("pins search_path on the security definer CRM check", () => {
    expect(readMigration()).toMatch(
      /alter function public\.can_manage_crm\(\)\s+set search_path = ''/i,
    );
  });

  test("tolerates heartbeat() being absent and does not rewrite data or policies", () => {
    const sql = readMigration();
    expect(sql).toMatch(/to_regprocedure\('public\.heartbeat\(\)'\)/i);
    expect(sql).not.toMatch(/\b(drop|delete|update|insert|create policy|alter table)\b/i);
  });
});
