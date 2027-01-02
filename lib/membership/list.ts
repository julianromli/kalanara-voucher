import { normalizeBuyerPhone } from "@/lib/admin/buyer-phone";
import { normalizeMemberPhone } from "@/lib/membership/phone";

// The member directory is filtered, sorted and paged in the database
// (list_admin_members / list_admin_member_follow_up, migration 042). This
// module keeps the row shape and the search rules the app passes to it.

export const NEAR_REWARD_LIMIT = 8;
export const FREQUENT_VISITOR_LIMIT = 5;

export interface MemberListRow {
  id: string;
  name: string;
  phone: string;
  effectiveTier: number;
  /** Level name from member_tiers. */
  tierName?: string;
  stampCount: number;
  lastVisitAt: string | null;
  createdAt: string;
  nextMilestone: number | null;
  nextRewardName: string | null;
  waConsent: boolean;
}

export interface MemberFollowUpGroups {
  nearReward: MemberListRow[];
  frequent: MemberListRow[];
}

export interface MemberListSearchTerms {
  /** Trimmed search text; "" means no search. Matched against the name. */
  query: string;
  /** The query as a full normalized member phone, if it is one. */
  phoneExact: string | null;
  /** Digit runs (3+ digits) the stored phone may contain. */
  phoneFragments: string[];
}

/**
 * The search rules shared by the stamp log search and the
 * list_admin_members database function (migration 042).
 */
export function memberListSearchTerms(query: string): MemberListSearchTerms {
  const trimmed = query.trim();
  if (!trimmed) return { query: "", phoneExact: null, phoneFragments: [] };
  const phoneExact = normalizeMemberPhone(trimmed);
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 3) return { query: trimmed, phoneExact, phoneFragments: [] };
  // Same prefix cleanup as normalizeMemberPhone, then the buyer normalizer so
  // partial 08… / +62 / 62 / 8… queries line up with stored 62… numbers.
  let rest = digits;
  if (rest.startsWith("00")) rest = rest.slice(2);
  if (rest.startsWith("62") && rest.charAt(2) === "0") rest = `62${rest.slice(3)}`;
  const normalized = normalizeBuyerPhone(rest);
  const phoneFragments: string[] = [];
  if (normalized.length >= 3) phoneFragments.push(normalized);
  if (rest !== normalized && rest.length >= 3) phoneFragments.push(rest);
  return { query: trimmed, phoneExact, phoneFragments };
}

export function memberListQueryMatches(
  row: Pick<MemberListRow, "name" | "phone">,
  query: string,
): boolean {
  const terms = memberListSearchTerms(query);
  if (!terms.query) return true;
  if (row.name.toLowerCase().includes(terms.query.toLowerCase())) return true;
  if (terms.phoneExact && row.phone === terms.phoneExact) return true;
  return terms.phoneFragments.some((fragment) => row.phone.includes(fragment));
}
