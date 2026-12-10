import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const { listStampLogMock } = vi.hoisted(() => ({ listStampLogMock: vi.fn() }));

vi.mock("@/lib/actions/members", () => ({ listStampLog: listStampLogMock }));

import {
  DEFAULT_MEMBER_LIST_VIEW,
  MemberDirectory,
  type MemberListViewState,
} from "@/components/admin/members/member-directory";
import { membersExportHref } from "@/components/admin/members/members-export-link";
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
    fireEvent.click(screen.getByRole("tab", { name: "Stamp" }));
    expect(screen.getByRole("tab", { name: "Stamp" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "Stamp" })).toBeInTheDocument();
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

  test("each tab controls a panel that is in the DOM", () => {
    const { container } = render(
      <MemberDirectory
        page={buildAdminPage([member], 1, 1)}
        followUp={{ nearReward: [], frequent: [] }}
        query=""
        tier="all"
        onQueryChange={vi.fn()}
        onTierChange={vi.fn()}
        onPageChange={vi.fn()}
        onSelect={vi.fn()}
      />,
    );
    for (const tab of screen.getAllByRole("tab")) {
      const panel = container.querySelector(`#${tab.getAttribute("aria-controls")}`);
      expect(panel).not.toBeNull();
      expect(panel).toHaveAttribute("role", "tabpanel");
    }
    expect(container.querySelector("#member-list-panel-stamps")).toHaveAttribute("hidden");
    expect(listStampLogMock).not.toHaveBeenCalled();
  });

  test("arrow keys move between the view tabs", () => {
    renderDirectory();
    const memberTab = screen.getByRole("tab", { name: "Member" });
    fireEvent.keyDown(memberTab, { key: "ArrowRight" });
    const stampTab = screen.getByRole("tab", { name: "Stamp" });
    expect(stampTab).toHaveAttribute("aria-selected", "true");
    expect(stampTab).toHaveFocus();
  });

  test("view and stamp filters held by the parent survive a remount", async () => {
    let state: MemberListViewState = DEFAULT_MEMBER_LIST_VIEW;
    const props = {
      page: buildAdminPage([member], 1, 1),
      followUp: { nearReward: [], frequent: [] },
      query: "",
      tier: "all",
      onQueryChange: vi.fn(),
      onTierChange: vi.fn(),
      onPageChange: vi.fn(),
      onSelect: vi.fn(),
    };
    const first = render(
      <MemberDirectory {...props} listView={state} onListViewChange={(next) => (state = next)} />,
    );
    fireEvent.click(screen.getByRole("tab", { name: "Stamp" }));
    first.rerender(
      <MemberDirectory {...props} listView={state} onListViewChange={(next) => (state = next)} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Dibatalkan" }));
    first.unmount();

    render(<MemberDirectory {...props} listView={state} onListViewChange={(next) => (state = next)} />);
    expect(screen.getByRole("tab", { name: "Stamp" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "Dibatalkan" })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() =>
      expect(listStampLogMock).toHaveBeenLastCalledWith({ query: "", status: "voided", from: "", to: "", page: 1 }),
    );
  });

  test("export href keeps search text even when it is the word all", () => {
    expect(membersExportHref({ type: "members", q: "all", tier: "all" })).toBe(
      "/api/admin/members/export?type=members&q=all",
    );
  });
});
