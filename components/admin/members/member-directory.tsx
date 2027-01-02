"use client";

import { useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Search, Users } from "lucide-react";
import { AdminListPagination } from "@/components/admin/admin-list-pagination";
import {
  AdminEmptyState,
  AdminFilterBar,
  AdminSurface,
} from "@/components/admin/admin-page";
import { MembersExportLink } from "@/components/admin/members/members-export-link";
import { StampLog } from "@/components/admin/members/stamp-log";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAdminListUrl } from "@/hooks/use-admin-list-url";
import { formatBuyerPhone } from "@/lib/admin/buyer-phone";
import type { AdminPage } from "@/lib/actions/admin-pagination";
import type { ListMembersResult } from "@/lib/actions/members";
import type { MemberListRow } from "@/lib/membership/list";
import { firstName, formatMemberDate } from "@/lib/membership/format";
import { whatsAppLink } from "@/lib/membership/templates";
import type { StampLogRow } from "@/lib/membership/stamp-log";
import { cn } from "@/lib/utils";
import { TierPill } from "@/components/member/tier-pill";

const TIER_FILTERS = [
  { id: "all", label: "Semua" },
  { id: "0", label: "Member" },
  { id: "1", label: "Bronze" },
  { id: "2", label: "Silver" },
  { id: "3", label: "Gold" },
] as const;

export type MemberListView = "members" | "stamps";

interface MemberDirectoryProps {
  /** Which list the URL asks for (`?view=stamps`); the server loaded only that one. */
  view: MemberListView;
  /** The member list page; null when it failed to load (or the stamp view is open). */
  members: ListMembersResult | null;
  /** The stamp log page; null when it failed to load (or the member view is open). */
  stamps: AdminPage<StampLogRow> | null;
  onSelect: (memberId: string) => void;
}

function followUpReason(row: MemberListRow, kind: "near" | "frequent"): string {
  if (kind === "near") {
    const target = row.nextMilestone ?? row.stampCount + 1;
    const reward = row.nextRewardName?.trim();
    return reward ? `1 stamp lagi buat ${reward}` : `1 stamp lagi ke stamp ke-${target}`;
  }
  return `${row.stampCount} stamp periode ini`;
}

function followUpWaText(row: MemberListRow, kind: "near" | "frequent"): string {
  const first = firstName(row.name);
  if (kind === "near") {
    const reward = row.nextRewardName?.trim();
    if (reward) {
      return `Halo ${first}, tinggal 1 stamp lagi buat ${reward} di Kalanara. Mau atur jadwal?`;
    }
    const target = row.nextMilestone ?? row.stampCount + 1;
    return `Halo ${first}, tinggal 1 stamp lagi ke stamp ke-${target} di Kalanara. Mau atur jadwal?`;
  }
  return `Halo ${first}, kamu sudah ${row.stampCount} stamp periode ini di Kalanara. Mau treatment lagi?`;
}

function peopleCount(count: number): string {
  return `${count} orang`;
}

function FollowUpRow({
  row,
  kind,
  onSelect,
}: {
  row: MemberListRow;
  kind: "near" | "frequent";
  onSelect: (memberId: string) => void;
}) {
  const reason = followUpReason(row, kind);
  const waHref = row.waConsent ? whatsAppLink(row.phone, followUpWaText(row, kind)) : null;
  const lastVisit = row.lastVisitAt
    ? `Terakhir ${formatMemberDate(row.lastVisitAt)}`
    : "Belum ada kunjungan";

  return (
    <li className="flex items-start gap-2 py-2.5">
      <button
        type="button"
        onClick={() => onSelect(row.id)}
        className="min-w-0 flex-1 rounded-lg px-2 py-1 text-left transition-colors outline-none hover:bg-muted/40 focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-foreground">{row.name}</span>
          <TierPill tier={row.effectiveTier} label={row.tierName} />
        </span>
        <span className="mt-1 block text-sm text-pretty text-foreground">{reason}</span>
        <span className="mt-1 block text-xs text-pretty text-muted-foreground">
          {formatBuyerPhone(row.phone)}
          {" · "}
          {lastVisit}
          {" · "}
          <span className="tabular-nums">{row.stampCount} stamp</span>
        </span>
      </button>
      {waHref ? (
        <a
          href={waHref}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(event) => event.stopPropagation()}
          className="inline-flex min-h-11 shrink-0 items-center rounded-lg px-2.5 text-sm font-medium text-foreground outline-none hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50"
          aria-label={`Buka WhatsApp ${row.name}`}
        >
          WhatsApp
        </a>
      ) : null}
    </li>
  );
}

function FollowUpGroup({
  title,
  rows,
  kind,
  onSelect,
}: {
  title: string;
  rows: MemberListRow[];
  kind: "near" | "frequent";
  onSelect: (memberId: string) => void;
}) {
  if (rows.length === 0) return null;
  return (
    <div>
      <h3 className="px-2 text-xs font-medium text-muted-foreground">
        {title}
      </h3>
      <ul className="divide-y divide-border">
        {rows.map((row) => (
          <FollowUpRow key={`${kind}-${row.id}`} row={row} kind={kind} onSelect={onSelect} />
        ))}
      </ul>
    </div>
  );
}

function DirectoryTable({
  rows,
  onSelect,
}: {
  rows: MemberListRow[];
  onSelect: (memberId: string) => void;
}) {
  return (
    <>
      <div className="space-y-3 p-4 md:hidden">
        {rows.map((row) => (
          <button
            key={row.id}
            type="button"
            onClick={() => onSelect(row.id)}
            className="block w-full rounded-xl border border-border bg-card p-4 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium text-foreground">{row.name}</p>
                <p className="mt-1 text-sm text-muted-foreground">{formatBuyerPhone(row.phone)}</p>
              </div>
              <TierPill tier={row.effectiveTier} label={row.tierName} />
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <span className="tabular-nums text-foreground">{row.stampCount} stamp</span>
              <span>{row.lastVisitAt ? formatMemberDate(row.lastVisitAt) : "Belum ada kunjungan"}</span>
              <span>Sejak {formatMemberDate(row.createdAt)}</span>
            </div>
          </button>
        ))}
      </div>
      <div className="hidden min-w-0 overflow-x-auto md:block">
        <table className="w-full table-fixed" aria-label="Daftar member">
          <thead>
            <tr className="border-b border-border bg-muted/40">
              <th className="w-[26%] px-4 py-2.5 text-left text-xs font-medium text-muted-foreground xl:w-[22%]">Nama</th>
              <th className="w-[26%] px-4 py-2.5 text-left text-xs font-medium text-muted-foreground xl:w-[22%]">WhatsApp</th>
              <th className="w-[16%] px-4 py-2.5 text-left text-xs font-medium text-muted-foreground xl:w-[12%]">Level</th>
              <th className="w-[10%] px-4 py-2.5 text-left text-xs font-medium text-muted-foreground xl:w-[8%]">Stamp</th>
              <th className="w-[22%] px-4 py-2.5 text-left text-xs font-medium text-muted-foreground xl:w-[18%]">Terakhir</th>
              <th className="hidden px-4 py-2.5 text-left text-xs font-medium text-muted-foreground xl:table-cell xl:w-[18%]">Member sejak</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => (
              <tr
                key={row.id}
                className="cursor-pointer transition-colors hover:bg-muted/30"
                onClick={() => onSelect(row.id)}
              >
                <td className="px-4 py-2.5">
                  <button
                    type="button"
                    aria-label={`Buka kartu ${row.name}`}
                    className="block w-full truncate text-left text-sm font-medium text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  >
                    {row.name}
                  </button>
                </td>
                <td className="px-4 py-2.5 text-sm text-foreground">
                  {formatBuyerPhone(row.phone)}
                </td>
                <td className="px-4 py-2.5">
                  <TierPill tier={row.effectiveTier} label={row.tierName} />
                </td>
                <td className="px-4 py-2.5 text-sm tabular-nums">{row.stampCount}</td>
                <td className="px-4 py-2.5 text-sm text-muted-foreground">
                  {row.lastVisitAt ? formatMemberDate(row.lastVisitAt) : "Belum ada"}
                </td>
                <td className="hidden px-4 py-2.5 text-sm text-muted-foreground xl:table-cell">
                  {formatMemberDate(row.createdAt)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function MemberDirectory({ view, members, stamps, onSelect }: MemberDirectoryProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [isViewPending, startViewTransition] = useTransition();
  const followUp = view === "members" && members ? members.followUp : null;
  const followUpCount = followUp ? followUp.nearReward.length + followUp.frequent.length : 0;

  function changeView(next: string) {
    // Each list keeps its own filters in the URL; switching starts the other list fresh.
    startViewTransition(() => {
      router.replace(next === "stamps" ? `${pathname}?view=stamps` : pathname, { scroll: false });
    });
  }

  return (
    <div className="min-w-0 space-y-5">
      {followUp && followUpCount > 0 ? (
        <section aria-labelledby="siap-follow-up-heading" className="space-y-2">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <h2 id="siap-follow-up-heading" className="text-sm font-semibold">
              Siap follow up
            </h2>
            <p className="text-sm text-muted-foreground tabular-nums">{peopleCount(followUpCount)}</p>
          </div>
          <AdminSurface className="space-y-4">
            <FollowUpGroup
              title="Deket reward"
              rows={followUp.nearReward}
              kind="near"
              onSelect={onSelect}
            />
            <FollowUpGroup
              title="Sering datang"
              rows={followUp.frequent}
              kind="frequent"
              onSelect={onSelect}
            />
          </AdminSurface>
        </section>
      ) : null}

      <Tabs value={view} onValueChange={changeView} className="gap-3">
        <section aria-labelledby="semua-member-heading" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="semua-member-heading" className="text-sm font-semibold">
              {view === "members" ? "Semua member" : "Riwayat stamp"}
            </h2>
            <TabsList aria-label="Tampilan daftar" className={cn(isViewPending && "opacity-70")}>
              <TabsTrigger value="members">Member</TabsTrigger>
              <TabsTrigger value="stamps">Stamp</TabsTrigger>
            </TabsList>
          </div>
          <TabsContent value="members">
            <MemberList data={members} onSelect={onSelect} />
          </TabsContent>
          <TabsContent value="stamps">
            <StampLog page={stamps} onSelect={onSelect} />
          </TabsContent>
        </section>
      </Tabs>
    </div>
  );
}

// useAdminListUrl names its filter param; the member list filters by level.
const TIER_IDS = new Set<string>(TIER_FILTERS.map((item) => item.id));

/** Members, filtered and paged by the URL (`query`, `tier`, `page`); rows come from the server. */
function MemberList({
  data,
  onSelect,
}: {
  data: ListMembersResult | null;
  onSelect: (memberId: string) => void;
}) {
  const router = useRouter();
  const { query, setQuery, filter, setFilter, setPage, isPending } = useAdminListUrl({
    filterParam: "tier",
  });
  const tier = TIER_IDS.has(filter) ? filter : "all";
  const page = data?.page ?? null;
  const rows = page?.rows ?? [];
  const filtered = Boolean(query.trim()) || tier !== "all";

  return (
    <div className="space-y-3">
      <AdminSurface className="space-y-3">
        <AdminFilterBar>
          <div className="relative flex-1">
            <label htmlFor="member-directory-search" className="sr-only">
              Cari nama atau nomor HP
            </label>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-[18px] -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id="member-directory-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Cari nama atau nomor HP"
              className="h-11 pl-10"
              autoComplete="off"
              spellCheck={false}
            />
          </div>
        </AdminFilterBar>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filter level">
          {TIER_FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={tier === item.id}
              onClick={() => setFilter(item.id === "all" ? "ALL" : item.id)}
              className={cn(
                "inline-flex min-h-11 items-center rounded-full px-3 text-sm transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                tier === item.id
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:text-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </AdminSurface>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground tabular-nums" aria-live="polite">
          {`${page?.totalCount ?? 0} member`}
        </p>
        <MembersExportLink
          params={{ type: "members", q: query.trim(), tier }}
          disabled={!page || page.totalCount === 0}
        />
      </div>

      {!page ? (
        <AdminSurface padded={false}>
          <AdminEmptyState
            icon={<Users className="size-[22px]" aria-hidden="true" />}
            title="Daftar member gagal dimuat"
            description="Coba muat ulang. Kalau masih gagal, cek koneksi dulu."
          >
            <Button type="button" variant="outline" onClick={() => router.refresh()}>
              Coba lagi
            </Button>
          </AdminEmptyState>
        </AdminSurface>
      ) : rows.length === 0 ? (
        <AdminSurface padded={false}>
          <AdminEmptyState
            icon={<Users className="size-[22px]" aria-hidden="true" />}
            title={filtered ? "Tidak ada member" : "Belum ada member"}
            description={
              filtered
                ? "Coba nama, nomor, atau filter level yang lain."
                : "Member yang didaftarkan muncul di sini."
            }
          />
        </AdminSurface>
      ) : (
        <>
          <AdminSurface
            padded={false}
            className={cn("min-w-0 overflow-x-auto", isPending && "opacity-70")}
          >
            <DirectoryTable rows={rows} onSelect={onSelect} />
          </AdminSurface>
          {page.totalCount > 0 ? (
            <AdminListPagination
              itemLabel="member"
              page={page.page}
              pageSize={page.pageSize}
              totalCount={page.totalCount}
              totalPages={page.totalPages}
              onPageChange={setPage}
              disabled={isPending}
              className="border-0 px-0 pt-1"
            />
          ) : null}
        </>
      )}
    </div>
  );
}
