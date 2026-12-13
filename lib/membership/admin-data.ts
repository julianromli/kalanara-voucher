import "server-only";

import { jakartaDateISO } from "@/lib/membership/format";
import { addDays } from "@/lib/membership/rules";
import {
  buildMemberListRow,
  configuredRewardMilestones,
  type MemberListRecord,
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

export interface MemberListData {
  rows: MemberListRow[];
  milestones: number[];
}

export async function loadMemberListData(): Promise<MemberListData | null> {
  const supabase = getAdminClient();
  const today = jakartaDateISO();
  const [membersResult, stampsResult, rewardsResult, claimsResult] = await Promise.all([
    fetchAllRows<{
      id: string;
      name: string;
      phone: string;
      created_at: string;
      base_tier: number;
      cycle_start: string;
      wa_consent: boolean | null;
    }>(() => supabase.from("members").select("id, name, phone, created_at, base_tier, cycle_start, wa_consent")),
    // Voided stamps never count toward the total, the tier or the last visit
    // (buildMemberListRow skips them), so leave them in the database. Older
    // periods still load: the last visit and the period rollover need them.
    fetchAllRows<{
      member_id: string;
      cycle_start: string;
      visit_date: string;
      created_at: string;
    }>(() =>
      supabase
        .from("member_stamps")
        .select("id, member_id, cycle_start, visit_date, created_at")
        .is("voided_at", null),
    ),
    supabase.from("member_rewards").select("milestone, name").order("milestone"),
    // Only claims in the member's current period count. That period started
    // less than 12 months (at most 366 days) ago, so older claims never match.
    fetchAllRows<{ member_id: string; cycle_start: string; milestone: number }>(() =>
      supabase
        .from("member_reward_claims")
        .select("id, member_id, cycle_start, milestone")
        .gte("cycle_start", addDays(today, -366)),
    ),
  ]);
  if (membersResult.error || stampsResult.error || rewardsResult.error || claimsResult.error) {
    return null;
  }
  const members = membersResult.data;
  const stamps = stampsResult.data;
  const rewards = rewardsResult.data;

  const stampsByMember = new Map<string, MemberListRecord["stamps"]>();
  for (const stamp of stamps ?? []) {
    const visitAt =
      (typeof stamp.created_at === "string" && stamp.created_at) ||
      (typeof stamp.visit_date === "string" && stamp.visit_date) ||
      "";
    if (!visitAt) continue;
    const list = stampsByMember.get(stamp.member_id) ?? [];
    list.push({
      cycleStart: stamp.cycle_start,
      visitAt,
      voided: false,
    });
    stampsByMember.set(stamp.member_id, list);
  }

  const claimsByMember = new Map<string, NonNullable<MemberListRecord["claims"]>>();
  for (const claim of claimsResult.data ?? []) {
    const list = claimsByMember.get(claim.member_id) ?? [];
    list.push({ cycleStart: claim.cycle_start, milestone: claim.milestone });
    claimsByMember.set(claim.member_id, list);
  }

  const rewardNames = new Map<number, string>();
  for (const reward of rewards ?? []) {
    const name = (reward.name ?? "").trim();
    if (name) rewardNames.set(reward.milestone, name);
  }
  const milestones = configuredRewardMilestones(rewards ?? []);
  const rows = (members ?? []).map((member) =>
    buildMemberListRow(
      {
        id: member.id,
        name: member.name,
        phone: member.phone,
        createdAt: member.created_at,
        baseTier: member.base_tier,
        cycleStart: member.cycle_start,
        waConsent: member.wa_consent === true,
        stamps: stampsByMember.get(member.id) ?? [],
        claims: claimsByMember.get(member.id) ?? [],
      },
      today,
      rewardNames,
    ),
  );
  return { rows, milestones };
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
