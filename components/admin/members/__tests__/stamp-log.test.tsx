import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const { listStampLogMock } = vi.hoisted(() => ({ listStampLogMock: vi.fn() }));

vi.mock("@/lib/actions/members", () => ({ listStampLog: listStampLogMock }));

import { MemberDirectory } from "@/components/admin/members/member-directory";
import { buildAdminPage } from "@/lib/actions/admin-pagination";
import type { MemberListRow } from "@/lib/membership/list";
import type { StampLogRow } from "@/lib/membership/stamp-log";

const member: MemberListRow = {
  id: "m1",
  name: "Nanda",
  phone: "6283177181826",
  effectiveTier: 0,
  stampCount: 1,
  lastVisitAt: "2026-12-09T13:21:00Z",
  createdAt: "2026-12-09T13:20:00Z",
  nextMilestone: 5,
  nextRewardName: null,
  waConsent: true,
};

const stamp: StampLogRow = {
  id: "s1",
  memberId: "m1",
  memberName: "Nanda",
  memberPhone: "6283177181826",
  visitDate: "2026-12-09",
  recordedAt: "2026-12-09T13:21:00Z",
  serviceName: "Balinese Massage",
  cycleStart: "2026-12-09",
  voided: false,
  voidedAt: null,
  recordedBy: "Kasir Sore",
};

function renderDirectory(onSelect = vi.fn()) {
  render(
    <MemberDirectory
      page={buildAdminPage([member], 1, 1)}
      followUp={{ nearReward: [], frequent: [] }}
      query="nan"
      tier="0"
      onQueryChange={vi.fn()}
      onTierChange={vi.fn()}
      onPageChange={vi.fn()}
      onSelect={onSelect}
    />,
  );
  return onSelect;
}

describe("member directory export and stamp log", () => {
  beforeEach(() => {
    listStampLogMock.mockReset();
    listStampLogMock.mockResolvedValue({ status: "ok", page: buildAdminPage([stamp], 1, 1) });
  });

  test("member export link carries the current search and level", () => {
    renderDirectory();
    const link = screen.getByRole("link", { name: /Export CSV/ });
    expect(link).toHaveAttribute("href", "/api/admin/members/export?type=members&q=nan&tier=0");
  });

  test("Stamp view lists stamps and opens the member on click", async () => {
    const onSelect = renderDirectory();
    fireEvent.click(screen.getByRole("button", { name: "Stamp" }));
    expect(screen.getByRole("heading", { name: "Riwayat stamp" })).toBeInTheDocument();

    await waitFor(() => expect(screen.getAllByText("Balinese Massage").length).toBeGreaterThan(0));
    expect(listStampLogMock).toHaveBeenCalledWith({ query: "", status: "all", from: "", to: "", page: 1 });
    expect(screen.getByText("Kasir Sore")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Export CSV/ })).toHaveAttribute(
      "href",
      "/api/admin/members/export?type=stamps",
    );

    fireEvent.click(screen.getAllByText("Balinese Massage")[0]);
    expect(onSelect).toHaveBeenCalledWith("m1");
  });
});
