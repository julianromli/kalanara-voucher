import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

// Contract checks for migration 043. The behaviour itself is tested against a
// local Postgres by scripts/test-panel-migration-local.sh.
const sql = readFileSync(
  join(process.cwd(), "lib/supabase/migrations/043_panel_stamp_receipts.sql"),
  "utf8"
);

const signature = "public.panel_add_stamps(uuid, uuid, uuid, integer, text)";

describe("panel stamp receipts migration contract", () => {
  test("keeps receipts away from the public API roles", () => {
    expect(sql).toMatch(/ALTER TABLE public\.panel_stamp_receipts ENABLE ROW LEVEL SECURITY;/);
    expect(sql).toContain("REVOKE ALL ON TABLE public.panel_stamp_receipts FROM PUBLIC, anon, authenticated;");
  });

  test("runs panel_add_stamps as the caller with an empty search_path, service_role only", () => {
    expect(sql).toMatch(/SECURITY INVOKER\s+SET search_path = ''/);
    expect(sql).not.toMatch(/SECURITY DEFINER/);
    expect(sql).toContain(`REVOKE ALL ON FUNCTION ${signature}\n  FROM PUBLIC, anon, authenticated;`);
    expect(sql).toContain(`GRANT EXECUTE ON FUNCTION ${signature}\n  TO service_role;`);
  });

  test("stamps through member_add_stamp with the same-day confirm, never by inserting directly", () => {
    expect(sql).toContain("public.member_add_stamp(p_member_id, p_service_id, p_actor_id, true)");
    expect(sql).not.toMatch(/INSERT INTO public\.member_stamps/i);
  });
});
