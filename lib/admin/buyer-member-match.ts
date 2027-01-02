/** A buyer's membership. The level comes from the member_status view. */
export interface BuyerMemberLink {
  id: string;
  memberCode: string;
  effectiveTier: number;
}

export function memberAdminPath(memberIdOrCode: string): string {
  return `/admin/members?member=${encodeURIComponent(memberIdOrCode)}`;
}
