import { NextRequest, NextResponse } from "next/server";
import { AdminPermission } from "@/lib/auth/admin-rbac";
import {
  isAdminPermissionError,
  logAdminAudit,
  requireAdminPermission,
} from "@/lib/auth/admin-rbac-server";
import { loadMemberListData, loadStampLogRows } from "@/lib/membership/admin-data";
import { csvFileName } from "@/lib/membership/csv";
import { jakartaDateISO } from "@/lib/membership/format";
import { filterMemberList } from "@/lib/membership/list";
import {
  filterStampLog,
  memberListCsv,
  normalizeStampLogFilter,
  stampLogCsv,
} from "@/lib/membership/stamp-log";

// Admin CSV export of the member directory (?type=members) or the stamp log
// (?type=stamps). Filters mirror what the admin sees on /admin/members.
const TIERS = new Set(["all", "0", "1", "2", "3"]);

function csvResponse(body: string, fileName: string) {
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const type = params.get("type");
  if (type !== "members" && type !== "stamps") {
    return NextResponse.json({ status: "invalid" }, { status: 400 });
  }

  try {
    const access = await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
    const today = jakartaDateISO();

    if (type === "members") {
      const query = (params.get("q") ?? "").trim().slice(0, 100);
      const tierParam = params.get("tier") ?? "all";
      const tier = TIERS.has(tierParam) ? tierParam : "all";
      const data = await loadMemberListData();
      if (!data) return NextResponse.json({ status: "error" }, { status: 500 });
      const rows = filterMemberList(data.rows, { query, tier });
      logAdminAudit(access, {
        action: "members.export",
        details: { type, count: rows.length, query: query || null, tier },
      });
      return csvResponse(memberListCsv(rows), csvFileName("member", today));
    }

    const filter = normalizeStampLogFilter({
      query: params.get("q"),
      status: params.get("status"),
      from: params.get("from"),
      to: params.get("to"),
    });
    const all = await loadStampLogRows();
    if (!all) return NextResponse.json({ status: "error" }, { status: 500 });
    const rows = filterStampLog(all, filter);
    logAdminAudit(access, {
      action: "members.export",
      details: { type, count: rows.length, ...filter, query: filter.query || null },
    });
    return csvResponse(stampLogCsv(rows), csvFileName("stamp", today));
  } catch (error) {
    if (isAdminPermissionError(error)) {
      return NextResponse.json({ status: "forbidden" }, { status: error.status });
    }
    console.error("[MembersExport] Unexpected error:", error);
    return NextResponse.json({ status: "error" }, { status: 500 });
  }
}
