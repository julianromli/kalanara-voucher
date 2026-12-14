import "server-only";

import { ADMIN_PAGE_SIZE, buildAdminPage, type AdminPage } from "@/lib/actions/admin-pagination";
import {
  FREQUENT_VISITOR_LIMIT,
  NEAR_REWARD_LIMIT,
  memberListSearchTerms,
  type MemberFollowUpGroups,
  type MemberListRow,
} from "@/lib/membership/list";
import {
  DEFAULT_STAMP_LOG_FILTER,
  type StampLogFilter,
  type StampLogRow,
} from "@/lib/membership/stamp-log";
import { getAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";

// Loaders shared by the member server actions and the CSV export route.
// Callers check admin permission first; these read with the service role.

type MemberListDbRow = {
  id: string;
  name: string;
  phone: string;
  effective_tier: number;
  stamp_count: number;
  last_visit_at: string | null;
  created_at: string;
  next_milestone: number | null;
  next_reward_name: string | null;
  wa_consent: boolean;
};

export function toMemberListRow(row: MemberListDbRow): MemberListRow {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    effectiveTier: row.effective_tier,
    stampCount: row.stamp_count,
    lastVisitAt: row.last_visit_at,
    createdAt: row.created_at,
    nextMilestone: row.next_milestone,
    nextRewardName: row.next_reward_name,
    waConsent: row.wa_consent,
  };
}

/**
 * Members matching the search, sorted (last visit, then join date) and paged
 * in the database by list_admin_members (migration 042). Tier, stamp count and
 * next reward follow the same period roll-over as the member summary.
 * `tier` is "all" or "0".."3"; pageSize null returns every match (CSV export).
 */
async function queryMemberList(query: string, tier: string, page: number, pageSize: number | null) {
  const terms = memberListSearchTerms(query);
  const tierNumber = tier === "all" ? null : Number(tier);
  const { data, error } = await getAdminClient().rpc("list_admin_members", {
    p_query: terms.query,
    p_phone_exact: terms.phoneExact,
    p_phone_fragments: terms.phoneFragments,
    p_tier: Number.isInteger(tierNumber) ? tierNumber : null,
    p_page: page,
    p_page_size: pageSize,
  });
  if (error) {
    console.error("[members] list_admin_members failed:", error);
    return null;
  }
  return data ?? [];
}

export async function loadMemberListPage(input: {
  query: string;
  tier: string;
  page: number;
}): Promise<AdminPage<MemberListRow> | null> {
  const rows = await queryMemberList(input.query, input.tier, input.page, ADMIN_PAGE_SIZE);
  if (!rows) return null;
  return buildAdminPage(rows.map(toMemberListRow), rows[0]?.page ?? 1, Number(rows[0]?.total_count ?? 0));
}

export async function loadMemberListRows(query: string, tier: string): Promise<MemberListRow[] | null> {
  const rows = await queryMemberList(query, tier, 1, null);
  return rows ? rows.map(toMemberListRow) : null;
}

/** The "Siap follow up" groups (list_admin_member_follow_up, migration 042). */
export async function loadMemberFollowUp(): Promise<MemberFollowUpGroups | null> {
  const { data, error } = await getAdminClient().rpc("list_admin_member_follow_up", {
    p_near_limit: NEAR_REWARD_LIMIT,
    p_frequent_limit: FREQUENT_VISITOR_LIMIT,
  });
  if (error) {
    console.error("[members] list_admin_member_follow_up failed:", error);
    return null;
  }
  const rows = data ?? [];
  return {
    nearReward: rows.filter((row) => row.follow_up_group === "near").map(toMemberListRow),
    frequent: rows.filter((row) => row.follow_up_group === "frequent").map(toMemberListRow),
  };
}

/**
 * Stamp log rows, newest first. The status and visit-day bounds run in the
 * database; the name/phone/service search still runs on the returned rows
 * (it needs the member's name and phone, which live on another table).
 */
export async function loadStampLogRows(
  filter: Pick<StampLogFilter, "status" | "from" | "to"> = DEFAULT_STAMP_LOG_FILTER,
): Promise<StampLogRow[] | null> {
  const supabase = getAdminClient();
  const [stampsResult, membersResult, adminsResult] = await Promise.all([
    fetchAllRows<{
      id: string;
      member_id: string;
      cycle_start: string;
      visit_date: string;
      service_name: string;
      created_by: string | null;
      created_at: string;
      voided_at: string | null;
    }>(() => {
      let query = supabase
        .from("member_stamps")
        .select("id, member_id, cycle_start, visit_date, service_name, created_by, created_at, voided_at");
      if (filter.status === "active") query = query.is("voided_at", null);
      if (filter.status === "voided") query = query.not("voided_at", "is", null);
      if (filter.from) query = query.gte("visit_date", filter.from);
      if (filter.to) query = query.lte("visit_date", filter.to);
      return query;
    }),
    fetchAllRows<{ id: string; name: string; phone: string }>(() =>
      supabase.from("members").select("id, name, phone"),
    ),
    supabase.from("admins").select("id, name, email"),
  ]);
  if (stampsResult.error || membersResult.error || adminsResult.error) return null;

  const members = new Map(membersResult.data.map((member) => [member.id, member]));
  // An admin removed since leaves "recorded by" blank.
  const admins = new Map<string, string>();
  for (const admin of adminsResult.data ?? []) {
    admins.set(admin.id, (admin.name ?? "").trim() || admin.email);
  }

  const rows: StampLogRow[] = [];
  for (const stamp of stampsResult.data) {
    const member = members.get(stamp.member_id);
    if (!member) continue;
    rows.push({
      id: stamp.id,
      memberId: member.id,
      memberName: member.name,
      memberPhone: member.phone,
      visitDate: stamp.visit_date.slice(0, 10),
      recordedAt: stamp.created_at,
      serviceName: stamp.service_name,
      cycleStart: stamp.cycle_start,
      voided: stamp.voided_at != null,
      voidedAt: stamp.voided_at,
      recordedBy: stamp.created_by ? admins.get(stamp.created_by) ?? null : null,
    });
  }
  return rows;
}
