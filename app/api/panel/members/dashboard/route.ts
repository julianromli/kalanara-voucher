import { loadMemberFollowUp } from "@/lib/membership/admin-data";
import { jakartaDateISO } from "@/lib/membership/format";
import { memberListSearchTerms } from "@/lib/membership/list";
import { getAdminClient } from "@/lib/supabase/admin";
import { panelOk, panelRoute, throwDbError } from "@/lib/panel/route";

const NEW_MEMBER_LIMIT = 20;
const TIERS = [0, 1, 2, 3] as const;

// Member screen in Mode Kasir: members per level, "deket reward" and
// "sering datang", and today's stamps, claims and new members.
export const GET = panelRoute({ action: "panel.member_dashboard", write: false }, async () => {
  const supabase = getAdminClient();
  const terms = memberListSearchTerms("");

  async function countTier(tier: number | null) {
    const { data, error } = await supabase.rpc("list_admin_members", {
      p_query: terms.query,
      p_phone_exact: terms.phoneExact,
      p_phone_fragments: terms.phoneFragments,
      p_tier: tier,
      p_page: 1,
      p_page_size: 1,
    });
    if (error) throwDbError(error);
    return Number(data?.[0]?.total_count ?? 0);
  }

  const startOfToday = new Date(`${jakartaDateISO()}T00:00:00+07:00`).toISOString();

  const [total, tierCounts, followUp, stamps, claims, newMembers, newMemberRows] = await Promise.all([
    countTier(null),
    Promise.all(TIERS.map((tier) => countTier(tier))),
    loadMemberFollowUp(),
    supabase
      .from("member_stamps")
      .select("id", { count: "exact", head: true })
      .gte("created_at", startOfToday)
      .is("voided_at", null),
    supabase
      .from("member_reward_claims")
      .select("id", { count: "exact", head: true })
      .gte("claimed_at", startOfToday),
    supabase.from("members").select("id", { count: "exact", head: true }).gte("created_at", startOfToday),
    supabase
      .from("members")
      .select("id, name, phone, source, created_at")
      .gte("created_at", startOfToday)
      .order("created_at", { ascending: false })
      .limit(NEW_MEMBER_LIMIT),
  ]);

  if (!followUp) throwDbError({ code: "follow_up" });
  for (const result of [stamps, claims, newMembers, newMemberRows]) {
    if (result.error) throwDbError(result.error);
  }

  return panelOk({
    levels: {
      total,
      byTier: Object.fromEntries(TIERS.map((tier, index) => [String(tier), tierCounts[index]])),
    },
    followUp,
    today: {
      stamps: stamps.count ?? 0,
      claims: claims.count ?? 0,
      newMembers: newMembers.count ?? 0,
      newMemberList: (newMemberRows.data ?? []).map((row) => ({
        id: row.id,
        name: row.name,
        phone: row.phone,
        source: row.source,
        createdAt: row.created_at,
      })),
    },
  });
});
