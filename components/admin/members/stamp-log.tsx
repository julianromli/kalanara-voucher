"use client";

import { useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, Stamp } from "lucide-react";
import { AdminListPagination } from "@/components/admin/admin-list-pagination";
import {
  AdminEmptyState,
  AdminFilterBar,
  AdminSurface,
} from "@/components/admin/admin-page";
import { MembersExportLink } from "@/components/admin/members/members-export-link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAdminListUrl } from "@/hooks/use-admin-list-url";
import type { AdminPage } from "@/lib/actions/admin-pagination";
import { formatBuyerPhone } from "@/lib/admin/buyer-phone";
import { formatMemberDate, formatMemberTime } from "@/lib/membership/format";
import type { StampLogRow, StampLogStatus } from "@/lib/membership/stamp-log";
import { cn } from "@/lib/utils";

const STATUS_FILTERS: Array<{ id: StampLogStatus; label: string }> = [
  { id: "all", label: "Semua" },
  { id: "active", label: "Aktif" },
  { id: "voided", label: "Dibatalkan" },
];

interface StampLogProps {
  /** The page the server rendered for the URL filters; null when it failed to load. */
  page: AdminPage<StampLogRow> | null;
  onSelect: (memberId: string) => void;
}

function StatusLabel({ voided }: { voided: boolean }) {
  return voided ? (
    <span className="text-xs font-medium text-destructive">Dibatalkan</span>
  ) : (
    <span className="text-xs text-muted-foreground">Aktif</span>
  );
}

/**
 * Every stamp, newest first. Search, status, dates and page live in the URL
 * (`query`, `status`, `from`, `to`, `page`); the server renders the rows.
 */
export function StampLog({ page, onSelect }: StampLogProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const {
    query,
    setQuery,
    filter: statusParam,
    setFilter: setStatusParam,
    setPage,
    isPending: isListPending,
  } = useAdminListUrl({ filterParam: "status" });
  const [isDatePending, startDateTransition] = useTransition();
  const loading = isListPending || isDatePending;
  const status: StampLogStatus =
    statusParam === "active" || statusParam === "voided" ? statusParam : "all";
  const from = searchParams.get("from") ?? "";
  const to = searchParams.get("to") ?? "";
  const error = page == null;

  function replaceSearch(update: (params: URLSearchParams) => void) {
    const params = new URLSearchParams(searchParams.toString());
    update(params);
    params.delete("page");
    const search = params.toString();
    startDateTransition(() => {
      router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false });
    });
  }

  function setDate(key: "from" | "to", value: string) {
    replaceSearch((params) => {
      if (value) params.set(key, value);
      else params.delete(key);
    });
  }

  function resetFilters() {
    // The search box follows the URL once this lands.
    replaceSearch((params) => {
      for (const key of ["query", "status", "from", "to"]) params.delete(key);
    });
  }

  const filtered = Boolean(query.trim() || status !== "all" || from || to);
  const rows = page?.rows ?? [];
  const totalCount = page?.totalCount ?? 0;

  return (
    <div className="space-y-3">
      <AdminSurface className="space-y-3">
        <AdminFilterBar>
          <div className="relative flex-1">
            <label htmlFor="stamp-log-search" className="sr-only">
              Cari nama, nomor HP, atau layanan
            </label>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-[18px] -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id="stamp-log-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Cari nama, nomor HP, atau layanan"
              className="h-11 pl-10"
              autoComplete="off"
              spellCheck={false}
            />
          </div>
        </AdminFilterBar>
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <div className="flex flex-wrap gap-1" role="group" aria-label="Filter status stamp">
            {STATUS_FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={status === item.id}
                onClick={() => setStatusParam(item.id === "all" ? "ALL" : item.id)}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-full px-3 text-sm transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                  status === item.id
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid gap-1 text-xs text-muted-foreground">
              Dari tanggal
              <Input
                type="date"
                value={from}
                max={to || undefined}
                onChange={(event) => setDate("from", event.target.value)}
                className="h-11 w-40"
              />
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              Sampai tanggal
              <Input
                type="date"
                value={to}
                min={from || undefined}
                onChange={(event) => setDate("to", event.target.value)}
                className="h-11 w-40"
              />
            </label>
            {filtered ? (
              <Button
                type="button"
                variant="ghost"
                className="h-11"
                onClick={resetFilters}
              >
                Reset
              </Button>
            ) : null}
          </div>
        </div>
      </AdminSurface>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground tabular-nums" aria-live="polite">
          {`${totalCount} stamp`}
        </p>
        <MembersExportLink
          params={{ type: "stamps", q: query.trim(), status, from, to }}
          disabled={error || totalCount === 0}
        />
      </div>

      {error ? (
        <AdminSurface padded={false}>
          <AdminEmptyState
            icon={<Stamp className="size-[22px]" aria-hidden="true" />}
            title="Riwayat stamp gagal dimuat"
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
            icon={<Stamp className="size-[22px]" aria-hidden="true" />}
            title={filtered ? "Tidak ada stamp" : "Belum ada stamp"}
            description={
              filtered
                ? "Coba kata kunci, status, atau tanggal yang lain."
                : "Stamp yang dicatat muncul di sini."
            }
          />
        </AdminSurface>
      ) : (
        <>
          <AdminSurface
            padded={false}
            className={cn("min-w-0 overflow-x-auto", loading && "opacity-70")}
          >
            <>
                <ul className="divide-y divide-border md:hidden">
                  {rows.map((row) => (
                    <li key={row.id}>
                      <button
                        type="button"
                        onClick={() => onSelect(row.memberId)}
                        className="block w-full px-4 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="flex items-start justify-between gap-3">
                          <span className="min-w-0">
                            <span className="block font-medium text-foreground">{row.memberName}</span>
                            <span className="mt-0.5 block text-sm text-muted-foreground">{row.serviceName}</span>
                          </span>
                          <StatusLabel voided={row.voided} />
                        </span>
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {formatMemberDate(row.visitDate)}
                          {" · "}
                          {formatBuyerPhone(row.memberPhone)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                <table className="hidden w-full table-fixed md:table" aria-label="Riwayat stamp">
                  <thead>
                    <tr className="border-b border-border bg-muted/40">
                      <th className="w-[16%] px-4 py-2.5 text-left text-xs font-medium text-muted-foreground">Tanggal</th>
                      <th className="w-[22%] px-4 py-2.5 text-left text-xs font-medium text-muted-foreground">Nama</th>
                      <th className="hidden w-[20%] px-4 py-2.5 text-left text-xs font-medium text-muted-foreground xl:table-cell">WhatsApp</th>
                      <th className="w-[26%] px-4 py-2.5 text-left text-xs font-medium text-muted-foreground">Layanan</th>
                      <th className="w-[16%] px-4 py-2.5 text-left text-xs font-medium text-muted-foreground">Dicatat</th>
                      <th className="w-[12%] px-4 py-2.5 text-left text-xs font-medium text-muted-foreground">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {rows.map((row) => (
                      <tr
                        key={row.id}
                        className={cn(
                          "cursor-pointer transition-colors hover:bg-muted/30",
                          row.voided && "text-muted-foreground",
                        )}
                        onClick={() => onSelect(row.memberId)}
                      >
                        <td className="px-4 py-2.5 text-sm">{formatMemberDate(row.visitDate)}</td>
                        <td className="px-4 py-2.5">
                          <button
                            type="button"
                            aria-label={`Buka kartu ${row.memberName}`}
                            className="block w-full truncate text-left text-sm font-medium text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                          >
                            {row.memberName}
                          </button>
                        </td>
                        <td className="hidden px-4 py-2.5 text-sm xl:table-cell">
                          {formatBuyerPhone(row.memberPhone)}
                        </td>
                        <td className={cn("truncate px-4 py-2.5 text-sm", row.voided && "line-through")}>
                          {row.serviceName}
                        </td>
                        <td className="px-4 py-2.5 text-sm text-muted-foreground">
                          <span className="block tabular-nums">
                            {formatMemberDate(row.recordedAt)} · {formatMemberTime(row.recordedAt)}
                          </span>
                          {row.recordedBy ? (
                            <span className="block truncate text-xs">{row.recordedBy}</span>
                          ) : null}
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusLabel voided={row.voided} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
            </>
          </AdminSurface>
          {page && page.totalCount > 0 ? (
            <AdminListPagination
              itemLabel="stamp"
              page={page.page}
              pageSize={page.pageSize}
              totalCount={page.totalCount}
              totalPages={page.totalPages}
              onPageChange={setPage}
              disabled={loading}
              className="border-0 px-0 pt-1"
            />
          ) : null}
        </>
      )}
    </div>
  );
}
