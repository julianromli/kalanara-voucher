"use client";

import { useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Search01Icon, StampIcon } from "@hugeicons/core-free-icons";
import { AdminListPagination } from "@/components/admin/admin-list-pagination";
import {
  AdminEmptyState,
  AdminFilterBar,
  AdminSurface,
} from "@/components/admin/admin-page";
import { MembersExportLink } from "@/components/admin/members/members-export-link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { listStampLog } from "@/lib/actions/members";
import type { AdminPage } from "@/lib/actions/admin-pagination";
import { formatBuyerPhone } from "@/lib/admin/buyer-phone";
import { formatMemberDate } from "@/lib/membership/format";
import type { StampLogFilter, StampLogRow, StampLogStatus } from "@/lib/membership/stamp-log";
import { cn } from "@/lib/utils";

const STATUS_FILTERS: Array<{ id: StampLogStatus; label: string }> = [
  { id: "all", label: "Semua" },
  { id: "active", label: "Aktif" },
  { id: "voided", label: "Dibatalkan" },
];

const EMPTY_PAGE: AdminPage<StampLogRow> = {
  rows: [],
  page: 1,
  pageSize: 25,
  totalCount: 0,
  totalPages: 1,
};

interface StampLogProps {
  /** Filters and page live with the parent so they survive opening a member. */
  filter: StampLogFilter;
  pageNumber: number;
  onChange: (filter: StampLogFilter, pageNumber: number) => void;
  onSelect: (memberId: string) => void;
}

function recordedTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function StatusLabel({ voided }: { voided: boolean }) {
  return voided ? (
    <span className="text-xs font-medium text-destructive">Dibatalkan</span>
  ) : (
    <span className="text-xs text-muted-foreground">Aktif</span>
  );
}

export function StampLog({ filter, pageNumber, onChange, onSelect }: StampLogProps) {
  const { query, status, from, to } = filter;
  const [page, setPage] = useState(EMPTY_PAGE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const request = useRef(0);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      const requestId = request.current + 1;
      request.current = requestId;
      setLoading(true);
      listStampLog({ query, status, from, to, page: pageNumber })
        .then((result) => {
          if (requestId !== request.current) return;
          setLoading(false);
          if (result.status !== "ok") {
            setError(true);
            return;
          }
          setError(false);
          setPage(result.page);
        })
        .catch(() => {
          if (requestId !== request.current) return;
          setLoading(false);
          setError(true);
        });
    }, 250);
    return () => {
      window.clearTimeout(timeout);
      // Drop answers for the previous filters still on the way.
      request.current += 1;
    };
  }, [query, status, from, to, pageNumber, reloadKey]);

  // Any filter change goes back to page 1.
  function setFilter(patch: Partial<StampLogFilter>) {
    onChange({ ...filter, ...patch }, 1);
  }

  function setPageNumber(next: number) {
    onChange(filter, next);
  }

  const filtered = Boolean(query.trim() || status !== "all" || from || to);
  const rows = page.rows;

  return (
    <div className="space-y-3">
      <AdminSurface className="space-y-3">
        <AdminFilterBar>
          <div className="relative flex-1">
            <label htmlFor="stamp-log-search" className="sr-only">
              Cari nama, nomor HP, atau layanan
            </label>
            <HugeiconsIcon
              icon={Search01Icon}
              size={18}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id="stamp-log-search"
              value={query}
              onChange={(event) => setFilter({ query: event.target.value })}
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
                onClick={() => setFilter({ status: item.id })}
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
                onChange={(event) => setFilter({ from: event.target.value })}
                className="h-11 w-40"
              />
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              Sampai tanggal
              <Input
                type="date"
                value={to}
                min={from || undefined}
                onChange={(event) => setFilter({ to: event.target.value })}
                className="h-11 w-40"
              />
            </label>
            {filtered ? (
              <Button
                type="button"
                variant="ghost"
                className="h-11"
                onClick={() => onChange({ query: "", status: "all", from: "", to: "" }, 1)}
              >
                Reset
              </Button>
            ) : null}
          </div>
        </div>
      </AdminSurface>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground tabular-nums" aria-live="polite">
          {loading && rows.length === 0 ? "Memuat stamp…" : `${page.totalCount} stamp`}
        </p>
        <MembersExportLink
          params={{ type: "stamps", q: query.trim(), status, from, to }}
          disabled={error || page.totalCount === 0}
        />
      </div>

      {error ? (
        <AdminSurface padded={false}>
          <AdminEmptyState
            icon={<HugeiconsIcon icon={StampIcon} size={22} />}
            title="Riwayat stamp gagal dimuat"
            description="Coba muat ulang. Kalau masih gagal, cek koneksi dulu."
          >
            <Button type="button" variant="outline" onClick={() => setReloadKey((key) => key + 1)}>
              Coba lagi
            </Button>
          </AdminEmptyState>
        </AdminSurface>
      ) : rows.length === 0 && !loading ? (
        <AdminSurface padded={false}>
          <AdminEmptyState
            icon={<HugeiconsIcon icon={StampIcon} size={22} />}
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
            {rows.length === 0 ? (
              <div role="status" className="p-6 text-sm text-muted-foreground">
                Memuat riwayat stamp…
              </div>
            ) : (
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
                            {formatMemberDate(row.recordedAt)} · {recordedTime(row.recordedAt)}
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
            )}
          </AdminSurface>
          {page.totalCount > 0 ? (
            <AdminListPagination
              itemLabel="stamp"
              page={page.page}
              pageSize={page.pageSize}
              totalCount={page.totalCount}
              totalPages={page.totalPages}
              onPageChange={setPageNumber}
              disabled={loading}
              className="border-0 px-0 pt-1"
            />
          ) : null}
        </>
      )}
    </div>
  );
}
