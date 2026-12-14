import { toMemberListRow } from "@/lib/membership/admin-data";
import { FREQUENT_VISITOR_LIMIT, NEAR_REWARD_LIMIT } from "@/lib/membership/list";
import { getAdminClient } from "@/lib/supabase/admin";
import { asRecord, numberValue } from "@/lib/panel/members";
import { panelOk, panelRoute, throwDbError } from "@/lib/panel/route";
import type { Database } from "@/lib/database.types";

const NEW_MEMBER_LIMIT = 20;
const TIERS = ["0", "1", "2", "3"] as const;

type FollowUpRow = Database["public"]["Functions"]["list_admin_member_follow_up"]["Returns"][number];
type NewMemberRow = { id: string; name: string; phone: string; source: string; created_at: string };

function rows<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

// Member screen in Mode Kasir: members per level, "deket reward" and
// "sering datang", and today's stamps, claims and new members. One call to
// panel_member_dashboard (migration 044): one member scan for the levels, the
// follow-up groups from list_admin_member_follow_up, and "today" bounded by
// Jakarta midnight on both sides.
export const GET = panelRoute({ action: "panel.member_dashboard", write: false }, async () => {
  const { data, error } = await getAdminClient().rpc("panel_member_dashboard", {
    p_near_limit: NEAR_REWARD_LIMIT,
    p_frequent_limit: FREQUENT_VISITOR_LIMIT,
    p_new_member_limit: NEW_MEMBER_LIMIT,
  });
  if (error) throwDbError(error);
  const result = asRecord(data);
  const levels = asRecord(result?.levels);
  const byTier = asRecord(levels?.by_tier);
  const today = asRecord(result?.today);
  if (!levels || !byTier || !today) throwDbError({ code: "dashboard_shape" });

  const followUp = rows<FollowUpRow>(result?.follow_up);
  return panelOk({
    levels: {
      total: numberValue(levels.total) ?? 0,
      byTier: Object.fromEntries(TIERS.map((tier) => [tier, numberValue(byTier[tier]) ?? 0])),
    },
    followUp: {
      nearReward: followUp.filter((row) => row.follow_up_group === "near").map(toMemberListRow),
      frequent: followUp.filter((row) => row.follow_up_group === "frequent").map(toMemberListRow),
    },
    today: {
      stamps: numberValue(today.stamps) ?? 0,
      claims: numberValue(today.claims) ?? 0,
      newMembers: numberValue(today.new_members) ?? 0,
      newMemberList: rows<NewMemberRow>(today.new_member_list).map((row) => ({
        id: row.id,
        name: row.name,
        phone: row.phone,
        source: row.source,
        createdAt: row.created_at,
      })),
    },
  });
});
