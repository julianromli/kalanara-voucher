import { render, screen } from "@testing-library/react";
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
import { buildAdminPage, type AdminPage } from "@/lib/actions/admin-pagination";
import type { MemberListRow } from "@/lib/membership/list";

function row(overrides: Partial<MemberListRow> = {}): MemberListRow {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Rina Maharani",
    phone: "6281234564471",
    effectiveTier: 1,
    stampCount: 9,
    lastVisitAt: "2026-11-20T04:00:00Z",
    createdAt: "2026-03-12T03:00:00Z",
    nextMilestone: 10,
    nextRewardName: "Treatment gratis",
    waConsent: true,
    ...overrides,
  };
}

function renderMembers(
  page: AdminPage<MemberListRow>,
  followUp: { nearReward: MemberListRow[]; frequent: MemberListRow[] } = { nearReward: [], frequent: [] },
) {
  return render(
    <MemberDirectory
      view="members"
      members={{ status: "ok", page, followUp, milestones: [10] }}
      stamps={null}
      onSelect={vi.fn()}
    />,
  );
}

beforeEach(() => {
  navigation.search = "";
  navigation.replace.mockReset();
  navigation.refresh.mockReset();
});

describe("MemberDirectory", () => {
  test("treats a whitespace-only query as no filter in the empty state", () => {
    navigation.search = "query=%20%20%20";
    renderMembers(buildAdminPage([], 1, 0));
    expect(screen.getByText("Belum ada member")).toBeInTheDocument();
    expect(screen.queryByText("Tidak ada member")).not.toBeInTheDocument();
  });

  test("shows why a member is ready to follow up, with last visit and a WhatsApp action", () => {
    renderMembers(buildAdminPage([row()], 1, 1), { nearReward: [row()], frequent: [] });

    expect(screen.getByText("Siap follow up")).toBeInTheDocument();
    expect(screen.getAllByText("1 orang").length).toBeGreaterThan(0);
    expect(screen.getByText("1 stamp lagi buat Treatment gratis")).toBeInTheDocument();
    expect(screen.getByText(/Terakhir 20 Nov 2026/)).toBeInTheDocument();
    expect(screen.getAllByText(/9 stamp/).length).toBeGreaterThan(0);

    const wa = screen.getByRole("link", { name: "Buka WhatsApp Rina Maharani" });
    expect(wa).toHaveAttribute("href", expect.stringContaining("https://wa.me/6281234564471?text="));
    expect(decodeURIComponent(wa.getAttribute("href") ?? "")).toContain(
      "tinggal 1 stamp lagi buat Treatment gratis",
    );
  });

  test("hides the WhatsApp action when WhatsApp consent is off", () => {
    const declined = row({ waConsent: false });
    renderMembers(buildAdminPage([declined], 1, 1), { nearReward: [declined], frequent: [] });
    expect(screen.getByText("1 stamp lagi buat Treatment gratis")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Buka WhatsApp/ })).not.toBeInTheDocument();
  });

  test("hides the WhatsApp action when the phone cannot be opened in WhatsApp", () => {
    const invalid = row({ phone: "081234564471" });
    renderMembers(buildAdminPage([invalid], 1, 1), { nearReward: [invalid], frequent: [] });
    expect(screen.getByText("1 stamp lagi buat Treatment gratis")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Buka WhatsApp/ })).not.toBeInTheDocument();
  });

  test("hides follow-up when the server sent none (search or level filter on)", () => {
    navigation.search = "query=rina";
    renderMembers(buildAdminPage([row()], 1, 1));
    expect(screen.queryByText("Siap follow up")).not.toBeInTheDocument();
  });

  test("reads the level filter from the URL and offers a retry when the list failed", () => {
    navigation.search = "tier=1";
    render(<MemberDirectory view="members" members={null} stamps={null} onSelect={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Bronze" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Daftar member gagal dimuat")).toBeInTheDocument();
    screen.getByRole("button", { name: "Coba lagi" }).click();
    expect(navigation.refresh).toHaveBeenCalledTimes(1);
  });

  test("shows the visible range and page number", () => {
    const rows = Array.from({ length: 25 }, (_, index) =>
      row({
        id: `11111111-1111-4111-8111-${String(index + 26).padStart(12, "0")}`,
        name: `Member ${index + 26}`,
      }),
    );
    renderMembers({ rows, page: 2, pageSize: 25, totalCount: 1001, totalPages: 41 });
    expect(screen.getByText("Menampilkan 26–50 dari 1001 member")).toBeInTheDocument();
    expect(screen.getByText("Halaman 2 dari 41")).toBeInTheDocument();
  });
});
