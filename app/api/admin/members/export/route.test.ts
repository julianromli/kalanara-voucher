import { beforeEach, describe, expect, test, vi } from "vitest";
import { NextRequest } from "next/server";

const { requireMock, membersMock, stampsMock } = vi.hoisted(() => ({
  requireMock: vi.fn(),
  membersMock: vi.fn(),
  stampsMock: vi.fn(),
}));

vi.mock("@/lib/membership/admin-data", () => ({
  loadMemberListRows: membersMock,
  loadStampLogRows: stampsMock,
}));

vi.mock("@/lib/auth/admin-rbac-server", () => {
  class AdminPermissionError extends Error {
    status: 401 | 403;
    constructor(message: string, status: 401 | 403) {
      super(message);
      this.status = status;
    }
  }
  return {
    AdminPermissionError,
    isAdminPermissionError: (error: unknown) => error instanceof AdminPermissionError,
    requireAdminPermission: requireMock,
    logAdminAudit: vi.fn(),
  };
});

import { AdminPermissionError } from "@/lib/auth/admin-rbac-server";
import { GET } from "@/app/api/admin/members/export/route";

function get(query: string) {
  return new NextRequest(`http://localhost/api/admin/members/export?${query}`);
}

const member = {
  id: "m1",
  name: "Nanda",
  phone: "6283177181826",
  effectiveTier: 0,
  stampCount: 1,
  lastVisitAt: "2026-12-09T13:21:00.000Z",
  createdAt: "2026-12-09T13:20:00.000Z",
  nextMilestone: 5,
  nextRewardName: null,
  waConsent: true,
};

describe("GET /api/admin/members/export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireMock.mockResolvedValue({ userId: "u", email: "a@b.c", role: "STAFF" });
  });

  test("rejects an unknown type before reading data", async () => {
    const response = await GET(get("type=orders"));
    expect(response.status).toBe(400);
    expect(membersMock).not.toHaveBeenCalled();
  });

  test("refuses without member permission", async () => {
    requireMock.mockRejectedValue(new AdminPermissionError("Forbidden", 403));
    const response = await GET(get("type=members"));
    expect(response.status).toBe(403);
    expect(membersMock).not.toHaveBeenCalled();
  });

  test("downloads the filtered member list as CSV", async () => {
    // Search and tier run in the database (list_admin_members).
    membersMock.mockResolvedValue([member]);
    const response = await GET(get("type=members&tier=0&q=nan"));
    expect(membersMock).toHaveBeenCalledWith("nan", "0");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/csv");
    expect(response.headers.get("content-disposition")).toMatch(/attachment; filename="kalanara-member-\d{4}-\d{2}-\d{2}\.csv"/);
    const body = await response.text();
    expect(body).toContain("Nanda,0831 7718 1826,Member,1");
    expect(body).not.toContain("Diar");
  });

  test("downloads the stamp log as CSV", async () => {
    stampsMock.mockResolvedValue([
      {
        id: "s1",
        memberId: "m1",
        memberName: "Nanda",
        memberPhone: "6283177181826",
        visitDate: "2026-12-09",
        recordedAt: "2026-12-09T13:21:00.000Z",
        serviceName: "Balinese Massage",
        cycleStart: "2026-12-09",
        voided: false,
        voidedAt: null,
        recordedBy: null,
      },
      {
        id: "s2",
        memberId: "m2",
        memberName: "Diar",
        memberPhone: "6285773568070",
        visitDate: "2026-12-08",
        recordedAt: "2026-12-08T10:00:00.000Z",
        serviceName: "Lulur",
        cycleStart: "2026-12-08",
        voided: true,
        voidedAt: "2026-12-08T11:00:00.000Z",
        recordedBy: null,
      },
    ]);
    const response = await GET(get("type=stamps&status=active"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("kalanara-stamp-");
    const body = await response.text();
    expect(body).toContain("2026-12-09,2026-12-09 20:21,Nanda,0831 7718 1826,Balinese Massage");
    expect(body).not.toContain("Diar");
  });
});
