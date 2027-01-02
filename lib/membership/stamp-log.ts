import type { AdminPage } from "@/lib/actions/admin-pagination";
import { ADMIN_PAGE_SIZE, buildAdminPage } from "@/lib/actions/admin-pagination";
import {
  memberListQueryMatches,
  type MemberListRow,
} from "@/lib/membership/list";
import { tierName } from "@/lib/membership/rules";
import { buildCsv, csvJakartaDateTime, csvPhone } from "@/lib/membership/csv";

export type StampLogStatus = "all" | "active" | "voided";

export interface StampLogRow {
  id: string;
  memberId: string;
  memberName: string;
  memberPhone: string;
  /** Calendar day of the visit, YYYY-MM-DD. */
  visitDate: string;
  /** When the stamp was written, ISO timestamp. */
  recordedAt: string;
  serviceName: string;
  cycleStart: string;
  voided: boolean;
  voidedAt: string | null;
  recordedBy: string | null;
}

export interface StampLogFilter {
  query: string;
  status: StampLogStatus;
  /** Inclusive YYYY-MM-DD bounds on the visit day; empty means open. */
  from: string;
  to: string;
}

export const DEFAULT_STAMP_LOG_FILTER: StampLogFilter = { query: "", status: "all", from: "", to: "" };

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** YYYY-MM-DD that names a real calendar day (rejects 2026-02-31). */
export function isCalendarDay(value: string): boolean {
  if (!ISO_DAY.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function normalizeStampLogFilter(input: Partial<Record<keyof StampLogFilter, unknown>>): StampLogFilter {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const status = text(input.status);
  const from = text(input.from);
  const to = text(input.to);
  return {
    query: text(input.query).slice(0, 100),
    status: status === "active" || status === "voided" ? status : "all",
    from: isCalendarDay(from) ? from : "",
    to: isCalendarDay(to) ? to : "",
  };
}

export function compareStampLogRows(left: StampLogRow, right: StampLogRow): number {
  if (left.visitDate !== right.visitDate) return right.visitDate.localeCompare(left.visitDate);
  if (left.recordedAt !== right.recordedAt) return right.recordedAt.localeCompare(left.recordedAt);
  return left.id.localeCompare(right.id);
}

export function filterStampLog(rows: StampLogRow[], filter: StampLogFilter): StampLogRow[] {
  return rows
    .filter((row) => {
      if (filter.status === "active" && row.voided) return false;
      if (filter.status === "voided" && !row.voided) return false;
      if (filter.from && row.visitDate < filter.from) return false;
      if (filter.to && row.visitDate > filter.to) return false;
      if (!filter.query) return true;
      if (row.serviceName.toLowerCase().includes(filter.query.toLowerCase())) return true;
      // Same name/phone matching as the member directory search.
      return memberListQueryMatches({ name: row.memberName, phone: row.memberPhone }, filter.query);
    })
    .sort(compareStampLogRows);
}

export function paginateStampLog(rows: StampLogRow[], page: number): AdminPage<StampLogRow> {
  const pageSize = ADMIN_PAGE_SIZE;
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePage = Math.min(Math.max(1, Math.trunc(page) || 1), totalPages);
  const from = (safePage - 1) * pageSize;
  return buildAdminPage(rows.slice(from, from + pageSize), safePage, rows.length);
}

export function stampLogCsv(rows: StampLogRow[]): string {
  return buildCsv(
    [
      "Tanggal kunjungan",
      "Dicatat",
      "Nama",
      "WhatsApp",
      "Layanan",
      "Periode mulai",
      "Status",
      "Dibatalkan",
      "Dicatat oleh",
    ],
    rows.map((row) => [
      row.visitDate,
      csvJakartaDateTime(row.recordedAt),
      row.memberName,
      csvPhone(row.memberPhone),
      row.serviceName,
      row.cycleStart,
      row.voided ? "Dibatalkan" : "Aktif",
      csvJakartaDateTime(row.voidedAt),
      row.recordedBy ?? "",
    ]),
  );
}

export function memberListCsv(rows: MemberListRow[]): string {
  return buildCsv(
    [
      "Nama",
      "WhatsApp",
      "Level",
      "Stamp periode ini",
      "Reward berikutnya",
      "Kunjungan terakhir",
      "Member sejak",
      "Izin WhatsApp",
    ],
    rows.map((row) => [
      row.name,
      csvPhone(row.phone),
      row.tierName ?? tierName(row.effectiveTier),
      row.stampCount,
      row.nextMilestone
        ? row.nextRewardName
          ? `Stamp ke-${row.nextMilestone}: ${row.nextRewardName}`
          : `Stamp ke-${row.nextMilestone}`
        : "",
      csvJakartaDateTime(row.lastVisitAt),
      csvJakartaDateTime(row.createdAt),
      row.waConsent ? "Ya" : "Tidak",
    ]),
  );
}
