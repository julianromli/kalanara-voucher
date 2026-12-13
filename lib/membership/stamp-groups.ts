export interface MemberStampRow {
  member_id: string;
  cycle_start: string;
  visit_date: string;
  created_at: string;
  voided_at?: string | null;
}

export interface GroupedMemberStamp {
  cycleStart: string;
  visitAt: string;
  voided: boolean;
}

/**
 * Groups member_stamps rows by member. A stamp's visit time is its creation
 * time, else its visit date; a row with neither is skipped.
 */
export function groupStampsByMember(
  stamps: Iterable<MemberStampRow>
): Map<string, GroupedMemberStamp[]> {
  const byMember = new Map<string, GroupedMemberStamp[]>();
  for (const stamp of stamps) {
    const visitAt =
      (typeof stamp.created_at === "string" && stamp.created_at) ||
      (typeof stamp.visit_date === "string" && stamp.visit_date) ||
      "";
    if (!visitAt) continue;
    const list = byMember.get(stamp.member_id) ?? [];
    list.push({
      cycleStart: stamp.cycle_start,
      visitAt,
      voided: stamp.voided_at != null,
    });
    byMember.set(stamp.member_id, list);
  }
  return byMember;
}
