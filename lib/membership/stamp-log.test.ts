import { describe, expect, test } from "vitest";
import { buildCsv, csvCell, csvJakartaDateTime, csvPhone } from "@/lib/membership/csv";
import {
  filterStampLog,
  memberListCsv,
  normalizeStampLogFilter,
  paginateStampLog,
  stampLogCsv,
  type StampLogRow,
} from "@/lib/membership/stamp-log";
import type { MemberListRow } from "@/lib/membership/list";

function stamp(overrides: Partial<StampLogRow>): StampLogRow {
  return {
    id: "s1",
    memberId: "m1",
    memberName: "Nanda",
    memberPhone: "6283177181826",
    visitDate: "2026-12-09",
    recordedAt: "2026-12-09T13:21:00.000Z",
    serviceName: "Balinese Massage",
    cycleStart: "2026-11-01",
    voided: false,
    voidedAt: null,
    recordedBy: "Kasir",
    ...overrides,
  };
}

describe("csv helpers", () => {
  test("quotes separators and neutralizes formulas", () => {
    expect(csvCell('Pijat "Bali", 60m')).toBe('"Pijat ""Bali"", 60m"');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("\n=HYPERLINK(1)")).toBe('"\'\n=HYPERLINK(1)"');
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell(null)).toBe("");
  });

  test("builds BOM-prefixed CRLF text", () => {
    expect(buildCsv(["a", "b"], [[1, "x"]])).toBe("﻿a,b\r\n1,x\r\n");
  });

  test("formats phone in local form and time in Jakarta", () => {
    expect(csvPhone("6283177181826")).toBe("0831 7718 1826");
    expect(csvJakartaDateTime("2026-12-09T13:21:00.000Z")).toBe("2026-12-09 20:21");
    expect(csvJakartaDateTime(null)).toBe("");
  });
});

describe("stamp log", () => {
  const rows = [
    stamp({ id: "a", visitDate: "2026-12-07" }),
    stamp({ id: "b", visitDate: "2026-12-09", memberName: "Diar", memberPhone: "6285773568070" }),
    stamp({ id: "c", visitDate: "2026-12-08", voided: true, voidedAt: "2026-12-08T05:00:00.000Z", serviceName: "Lulur" }),
  ];

  test("normalizes unsafe filter input", () => {
    expect(normalizeStampLogFilter({ status: "x", from: "kemarin", to: "2026-12-31", query: "  ab " })).toEqual({
      query: "ab",
      status: "all",
      from: "",
      to: "2026-12-31",
    });
  });

  test("rejects dates that are not real calendar days", () => {
    expect(normalizeStampLogFilter({ from: "2026-02-31", to: "2028-02-29" })).toMatchObject({
      from: "",
      to: "2028-02-29",
    });
  });

  test("filters by status, date range, and query; newest visit first", () => {
    const all = normalizeStampLogFilter({});
    expect(filterStampLog(rows, all).map((row) => row.id)).toEqual(["b", "c", "a"]);
    expect(filterStampLog(rows, { ...all, status: "voided" }).map((row) => row.id)).toEqual(["c"]);
    expect(filterStampLog(rows, { ...all, status: "active" }).map((row) => row.id)).toEqual(["b", "a"]);
    expect(filterStampLog(rows, { ...all, from: "2026-12-08", to: "2026-12-08" }).map((row) => row.id)).toEqual(["c"]);
    expect(filterStampLog(rows, { ...all, query: "diar" }).map((row) => row.id)).toEqual(["b"]);
    expect(filterStampLog(rows, { ...all, query: "0857" }).map((row) => row.id)).toEqual(["b"]);
    expect(filterStampLog(rows, { ...all, query: "lulur" }).map((row) => row.id)).toEqual(["c"]);
  });

  test("clamps the page", () => {
    const many = Array.from({ length: 30 }, (_, index) => stamp({ id: `s${index}` }));
    const page = paginateStampLog(many, 9);
    expect(page.page).toBe(2);
    expect(page.rows).toHaveLength(5);
    expect(page.totalCount).toBe(30);
  });

  test("writes the stamp CSV", () => {
    const lines = stampLogCsv([rows[2]]).replace("﻿", "").trim().split("\r\n");
    expect(lines[0]).toBe(
      "Tanggal kunjungan,Dicatat,Nama,WhatsApp,Layanan,Periode mulai,Status,Dibatalkan,Dicatat oleh",
    );
    expect(lines[1]).toBe(
      "2026-12-08,2026-12-09 20:21,Nanda,0831 7718 1826,Lulur,2026-11-01,Dibatalkan,2026-12-08 12:00,Kasir",
    );
  });

  test("writes the member CSV", () => {
    const member: MemberListRow = {
      id: "m1",
      name: "Putri Nur Aini",
      phone: "6281314372707",
      effectiveTier: 1,
      stampCount: 7,
      lastVisitAt: "2026-12-09T11:50:00.000Z",
      createdAt: "2026-11-28T03:00:00.000Z",
      nextMilestone: 10,
      nextRewardName: "Free scrub",
      waConsent: true,
    };
    const lines = memberListCsv([member]).replace("﻿", "").trim().split("\r\n");
    expect(lines[1]).toBe(
      "Putri Nur Aini,0813 1437 2707,Bronze,7,Stamp ke-10: Free scrub,2026-12-09 18:50,2026-11-28 10:00,Ya",
    );
  });
});
