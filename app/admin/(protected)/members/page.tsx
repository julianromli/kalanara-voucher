import { MembersClient } from "@/components/admin/members/members-client";
import type { MemberListView } from "@/components/admin/members/member-directory";
import { normalizeAdminListParams } from "@/lib/actions/admin-pagination";
import {
  findMember,
  getMember,
  listMembers,
  listRecentMembers,
  listStampLog,
  listStampServices,
} from "@/lib/actions/members";
import { requireAdminRouteAccess } from "@/lib/auth/admin-rbac-server";
import { normalizeStampLogFilter } from "@/lib/membership/stamp-log";
import type { MemberSummary } from "@/lib/membership/summary";

type SearchValue = string | string[] | undefined;

interface AdminMembersPageProps {
  searchParams: Promise<{
    member?: SearchValue;
    view?: SearchValue;
    query?: SearchValue;
    tier?: SearchValue;
    status?: SearchValue;
    from?: SearchValue;
    to?: SearchValue;
    page?: SearchValue;
  }>;
}

const TIER_FILTERS = ["ALL", "0", "1", "2", "3"] as const;

function firstValue(value: SearchValue): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

/** `?member=` takes a member id, card token, phone or member code. */
async function resolveMemberLink(raw: string): Promise<MemberSummary | null> {
  try {
    const byId = await getMember(raw);
    if (byId.status === "ok") return byId.summary;
    const scanned = await findMember({ scan: raw });
    return scanned.status === "ok" ? scanned.summary : null;
  } catch {
    return null;
  }
}

export default async function AdminMembersPage({ searchParams }: AdminMembersPageProps) {
  await requireAdminRouteAccess("/admin/members");
  const raw = await searchParams;
  const memberLink = firstValue(raw.member)?.trim() ?? "";
  const view: MemberListView = firstValue(raw.view) === "stamps" ? "stamps" : "members";
  const list = normalizeAdminListParams(
    { page: raw.page, query: raw.query, filter: raw.tier },
    TIER_FILTERS,
  );

  const [recent, services, summary] = await Promise.all([
    listRecentMembers(),
    listStampServices(),
    memberLink ? resolveMemberLink(memberLink) : Promise.resolve(null),
  ]);
  // A linked card hides the lists, and going back re-renders them, so only
  // load the list the URL asks for when no card is open.
  const [members, stamps] = summary
    ? [null, null]
    : await Promise.all([
        view === "members"
          ? listMembers({
              page: list.page,
              query: list.query,
              tier: list.filter === "ALL" ? "all" : list.filter,
            })
          : null,
        view === "stamps"
          ? listStampLog({
              ...normalizeStampLogFilter({
                query: firstValue(raw.query),
                status: firstValue(raw.status),
                from: firstValue(raw.from),
                to: firstValue(raw.to),
              }),
              page: list.page,
            })
          : null,
      ]);

  // "Kembali ke daftar" from a linked card keeps the list filters, minus ?member=.
  const listParams = new URLSearchParams();
  for (const [key, value] of Object.entries(raw)) {
    const first = firstValue(value);
    if (key !== "member" && first) listParams.set(key, first);
  }
  const listSearch = listParams.toString();

  return (
    <MembersClient
      // A different ?member= opens a fresh page state for that member.
      key={memberLink}
      initialRecent={recent.status === "ok" ? recent.members : []}
      initialSummary={summary}
      memberLinkFailed={Boolean(memberLink) && !summary}
      listHref={listSearch ? `/admin/members?${listSearch}` : "/admin/members"}
      view={view}
      members={members?.status === "ok" ? members : null}
      stamps={stamps?.status === "ok" ? stamps.page : null}
      services={services.status === "ok" ? services.services : []}
      servicesError={services.status !== "ok"}
    />
  );
}
