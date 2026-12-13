import { describe, expect, test } from "vitest";
import { groupStampsByMember } from "@/lib/membership/stamp-groups";

describe("groupStampsByMember", () => {
  test("groups by member, prefers created_at, marks voided and skips rows without a time", () => {
    const groups = groupStampsByMember([
      { member_id: "a", cycle_start: "2026-01-01", visit_date: "2026-02-01", created_at: "2026-02-01T04:00:00Z" },
      { member_id: "a", cycle_start: "2026-01-01", visit_date: "2026-02-02", created_at: "", voided_at: "x" },
      { member_id: "b", cycle_start: "2026-01-01", visit_date: "", created_at: "" },
    ]);

    expect(groups.get("a")).toEqual([
      { cycleStart: "2026-01-01", visitAt: "2026-02-01T04:00:00Z", voided: false },
      { cycleStart: "2026-01-01", visitAt: "2026-02-02", voided: true },
    ]);
    expect(groups.has("b")).toBe(false);
  });
});
