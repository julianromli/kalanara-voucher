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

const sql044 = readFileSync(
  join(process.cwd(), "lib/supabase/migrations/044_panel_dashboard_and_service_check.sql"),
  "utf8"
);
const dashboardSignature = "public.panel_member_dashboard(integer, integer, integer)";

describe("panel dashboard and service check migration contract", () => {
  test("the dashboard runs as the caller, read only, service_role only", () => {
    expect(sql044).toMatch(/STABLE\s+SECURITY INVOKER\s+SET search_path = ''/);
    expect(sql044).not.toMatch(/SECURITY DEFINER/);
    expect(sql044).toContain(`REVOKE ALL ON FUNCTION ${dashboardSignature}
  FROM PUBLIC, anon, authenticated;`);
    expect(sql044).toContain(`GRANT EXECUTE ON FUNCTION ${dashboardSignature}
  TO service_role;`);
  });

  test("panel_add_stamps checks the service before the first member_add_stamp", () => {
    const serviceCheck = sql044.indexOf("FROM public.services WHERE id = p_service_id AND is_active = true");
    const firstStamp = sql044.indexOf("public.member_add_stamp(p_member_id, p_service_id, p_actor_id, true)");
    expect(serviceCheck).toBeGreaterThan(0);
    expect(serviceCheck).toBeLessThan(firstStamp);
    expect(sql044).toContain(`REVOKE ALL ON FUNCTION ${signature}
  FROM PUBLIC, anon, authenticated;`);
  });
});
