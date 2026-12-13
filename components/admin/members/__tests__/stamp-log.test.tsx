import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const { navigation } = vi.hoisted(() => ({
  navigation: { search: "", replace: vi.fn(), refresh: vi.fn() },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: navigation.replace, refresh: navigation.refresh }),
  usePathname: () => "/admin/members",
  useSearchParams: () => new URLSearchParams(navigation.search),
}));

import { MemberDirectory } from "@/components/admin/members/member-directory";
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

function renderMembers(onSelect = vi.fn()) {
  render(
    <MemberDirectory
      view="members"
      members={{
        status: "ok",
        page: buildAdminPage([member], 1, 1),
        followUp: { nearReward: [], frequent: [] },
        milestones: [5],
      }}
      stamps={null}
      onSelect={onSelect}
    />,
  );
  return onSelect;
}

function renderStamps(onSelect = vi.fn()) {
  render(
    <MemberDirectory
      view="stamps"
      members={null}
      stamps={buildAdminPage([stamp], 1, 1)}
      onSelect={onSelect}
    />,
  );
  return onSelect;
}

describe("member directory export and stamp log", () => {
  beforeEach(() => {
    navigation.search = "";
    navigation.replace.mockReset();
    navigation.refresh.mockReset();
  });

  test("member export link carries the search and level from the URL", () => {
    navigation.search = "query=nan&tier=0";
    renderMembers();
    const link = screen.getByRole("link", { name: /Export CSV/ });
    expect(link).toHaveAttribute("href", "/api/admin/members/export?type=members&q=nan&tier=0");
  });

  test("the Stamp tab switches the URL to the stamp view, dropping member filters", () => {
    navigation.search = "query=nan&tier=0&page=2";
    renderMembers();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Stamp" }));
    expect(navigation.replace).toHaveBeenCalledWith("/admin/members?view=stamps", { scroll: false });
  });

  test("Stamp view lists the server rows and opens the member on click", () => {
    navigation.search = "view=stamps";
    const onSelect = renderStamps();
    expect(screen.getByRole("tab", { name: "Stamp" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "Stamp" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Riwayat stamp" })).toBeInTheDocument();
    expect(screen.getByText("Kasir Sore")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Export CSV/ })).toHaveAttribute(
      "href",
      "/api/admin/members/export?type=stamps",
    );

    fireEvent.click(screen.getAllByText("Balinese Massage")[0]);
    expect(onSelect).toHaveBeenCalledWith("m1");
  });

  test("stamp filters live in the URL and reset back to page 1", () => {
    navigation.search = "view=stamps&status=voided&from=2026-12-01&page=3";
    renderStamps();
    expect(screen.getByRole("button", { name: "Dibatalkan" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Dari tanggal")).toHaveValue("2026-12-01");

    fireEvent.change(screen.getByLabelText("Sampai tanggal"), { target: { value: "2026-12-09" } });
    expect(navigation.replace).toHaveBeenLastCalledWith(
      "/admin/members?view=stamps&status=voided&from=2026-12-01&to=2026-12-09",
      { scroll: false },
    );

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(navigation.replace).toHaveBeenLastCalledWith("/admin/members?view=stamps", { scroll: false });
  });

  test("arrow keys move between the view tabs", async () => {
    renderMembers();
    const memberTab = screen.getByRole("tab", { name: "Member" });
    memberTab.focus();
    fireEvent.keyDown(memberTab, { key: "ArrowRight" });
    await waitFor(() => expect(screen.getByRole("tab", { name: "Stamp" })).toHaveFocus());
  });

  test("export href keeps search text even when it is the word all", () => {
    expect(membersExportHref({ type: "members", q: "all", tier: "all" })).toBe(
      "/api/admin/members/export?type=members&q=all",
    );
  });
});
