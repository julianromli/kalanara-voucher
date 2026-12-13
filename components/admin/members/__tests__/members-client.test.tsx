import type { ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
window.ResizeObserver = MockResizeObserver as unknown as typeof window.ResizeObserver;
import type { MemberSummary } from "@/lib/membership/summary";

const { actions, routerPush, routerReplace, routerRefresh, hasPermission, getBuyerOrders } = vi.hoisted(() => ({
  actions: {
    addStamp: vi.fn(),
    findMember: vi.fn(),
    getMember: vi.fn(),
    getMemberWaLink: vi.fn(),
    listRecentMembers: vi.fn(),
    listMembers: vi.fn(),
    searchMembers: vi.fn(),
    redeemBirthday: vi.fn(),
    rotateCardToken: vi.fn(),
    voidClaim: vi.fn(),
    voidStamp: vi.fn(),
    registerMember: vi.fn(),
    claimReward: vi.fn(),
    updateMember: vi.fn(),
    listMemberProfileAudit: vi.fn(),
    listStampHistory: vi.fn(),
    correctVoidStamp: vi.fn(),
    correctStampService: vi.fn(),
    correctStampDate: vi.fn(),
    addPastStamp: vi.fn(),
  },
  routerPush: vi.fn(),
  routerReplace: vi.fn(),
  routerRefresh: vi.fn(),
  hasPermission: vi.fn(),
  getBuyerOrders: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/actions/members", () => actions);
vi.mock("@/lib/actions/buyers", () => ({
  getBuyerOrders,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routerPush, replace: routerReplace, refresh: routerRefresh }),
  usePathname: () => "/admin/members",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ hasPermission }),
}));
vi.mock("@/components/admin/dashboard-header", () => ({
  DashboardHeader: ({
    title,
    endSlot,
  }: {
    title: string;
    endSlot?: ReactNode;
  }) => (
    <header>
      <h1>{title}</h1>
      {endSlot}
    </header>
  ),
}));

import { MembersClient } from "@/components/admin/members/members-client";
import { buildAdminPage } from "@/lib/actions/admin-pagination";
import { AdminPermission } from "@/lib/auth/admin-rbac";
import type { MemberListRow } from "@/lib/membership/list";
import { ToastProvider } from "@/context/ToastContext";

const BRONZE_BANNER = /kebuka, dan Rina naik ke Bronze/;
const MEMBER_ID = "11111111-1111-4111-8111-111111111111";
const SERVICE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function listRow(overrides: Partial<MemberListRow> = {}): MemberListRow {
  return {
    id: MEMBER_ID,
    name: "Rina Maharani",
    phone: "6281234564471",
    effectiveTier: 0,
    stampCount: 4,
    lastVisitAt: "2026-11-20T04:00:00Z",
    createdAt: "2026-03-12T03:00:00Z",
    nextMilestone: 5,
    nextRewardName: "Totok gratis",
    waConsent: true,
    ...overrides,
  };
}

function emptyListResult() {
  return {
    status: "ok" as const,
    page: buildAdminPage<MemberListRow>([], 1, 0),
    followUp: { nearReward: [] as MemberListRow[], frequent: [] as MemberListRow[] },
    milestones: [5, 10, 15, 20, 25, 30],
  };
}

function summary(count: number): MemberSummary {
  const tier = count >= 30 ? 3 : count >= 20 ? 2 : count >= 10 ? 1 : 0;
  return {
    id: MEMBER_ID,
    name: "Rina Maharani",
    phone: "6281234564471",
    birthDate: "1994-03-12",
    waConsent: true,
    memberCode: "7KQ2X9",
    source: "cashier",
    createdAt: "2026-03-12T03:00:00Z",
    cardToken: "a".repeat(48),
    stampCount: count,
    baseTier: 0,
    effectiveTier: tier,
    cycleStart: "2026-03-12",
    rolledCycles: 0,
    tierBefore: null,
    resetOn: "2027-03-12",
    birthday: {
      eligible: false,
      redeemed: false,
      occurrence: "2027-03-12",
      windowStart: "2027-03-09",
      windowEnd: "2027-03-15",
      birthdayYear: 2027,
    },
    lastTreatment: null,
    rewards: [5, 10, 15, 20, 25, 30].map((milestone) => ({
      milestone,
      name: milestone === 10 ? "Treatment gratis" : null,
      note: null,
      claimId: null,
      claimedName: null,
      claimedService: null,
      claimedAt: null,
      claimedByName: null,
    })),
    stamps: [],
    claims: [],
    birthdayRedemptions: [],
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function stampResult(count: number, tierBefore: number, tierAfter: number, openedReward: string | null) {
  return {
    status: "ok",
    summary: summary(count),
    stampId: `99999999-9999-4999-8999-${String(count).padStart(12, "0")}`,
    count,
    serviceName: "Body Massage",
    tierBefore,
    tierAfter,
    openedReward,
    resetOn: "2027-03-12",
    createdAt: new Date().toISOString(),
  };
}

async function openRina(count: number) {
  actions.getMember.mockResolvedValueOnce({ status: "ok", summary: summary(count) });
  render(
    <ToastProvider>
      <MembersClient
        initialRecent={[
          {
            id: MEMBER_ID,
            name: "Rina Maharani",
            source: "cashier",
            created_at: "2026-03-12T03:00:00Z",
            stamp_count: count,
            last_stamp_at: null,
            last_stamp_service: null,
            last_claim_at: null,
            last_claim_name: null,
          },
        ]}
        services={[{ id: SERVICE_ID, name: "Body Massage", duration: 60 }]}
      />
    </ToastProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: /Rina Maharani/ }));
  await waitFor(() => expect(shownCount()).toBe(String(count)));
}

function shownCount(): string {
  const figure = document.querySelector("p.text-4xl");
  return figure?.firstChild?.textContent?.trim() ?? "";
}

beforeEach(() => {
  vi.clearAllMocks();
  hasPermission.mockReturnValue(true);
  actions.listRecentMembers.mockResolvedValue({ status: "ok", members: [] });
  actions.listMembers.mockResolvedValue(emptyListResult());
  actions.searchMembers.mockResolvedValue({ status: "ok", members: [] });
  actions.listMemberProfileAudit.mockResolvedValue({ status: "ok", rows: [] });
  actions.listStampHistory.mockResolvedValue({ status: "error" });
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: vi.fn(() => Promise.reject(new Error("denied"))) },
  });
});

describe("MembersClient stamp flow", () => {
  test("add and undo use the member each action sends back, with no extra reload", async () => {
    await openRina(9);
    expect(shownCount()).toBe("9");
    // Reward names keep the admin's casing.
    expect(screen.getByText("1 stamp lagi buat Treatment gratis")).toBeInTheDocument();
    expect(actions.getMember).toHaveBeenCalledTimes(1);

    actions.addStamp.mockResolvedValueOnce(stampResult(10, 0, 1, "Treatment gratis"));
    actions.voidStamp.mockResolvedValueOnce({ status: "ok", memberId: MEMBER_ID, summary: summary(9) });

    fireEvent.click(screen.getByRole("button", { name: "Tambah stamp" }));
    await waitFor(() => expect(shownCount()).toBe("10"));
    fireEvent.click(await screen.findByRole("button", { name: "Batalkan" }));
    await waitFor(() => expect(shownCount()).toBe("9"));
    expect(actions.voidStamp).toHaveBeenCalledTimes(1);
    // Only the open itself fetched the member; the writes sent it back.
    expect(actions.getMember).toHaveBeenCalledTimes(1);
  });

  test("a slow stamp answer never overwrites a member opened after it", async () => {
    await openRina(9);
    const add = deferred<ReturnType<typeof stampResult>>();
    actions.addStamp.mockReturnValueOnce(add.promise);
    fireEvent.click(screen.getByRole("button", { name: "Tambah stamp" }));

    actions.getMember.mockResolvedValueOnce({
      status: "ok",
      summary: { ...summary(2), id: "22222222-2222-4222-8222-222222222222", name: "Dinda Salsabilla" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Rina Maharani/ }));
    await waitFor(() => expect(shownCount()).toBe("2"));

    await act(async () => {
      add.resolve(stampResult(10, 0, 1, "Treatment gratis"));
      await add.promise;
    });
    expect(shownCount()).toBe("2");
    expect(screen.getByRole("heading", { name: "Dinda Salsabilla" })).toBeInTheDocument();
  });

  test("the banner shows only the latest stamp's change (bug 2)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await openRina(9);

      actions.addStamp.mockResolvedValueOnce(stampResult(10, 0, 1, "Treatment gratis"));
      fireEvent.click(screen.getByRole("button", { name: "Tambah stamp" }));
      expect(await screen.findByText(BRONZE_BANNER)).toBeInTheDocument();

      // "Udah dapat stamp hari ini" replaces the button for 6s.
      await act(async () => {
        vi.advanceTimersByTime(6100);
      });

      // A plain stamp clears the old tier-up banner.
      actions.addStamp.mockResolvedValueOnce(stampResult(11, 1, 1, null));
      fireEvent.click(await screen.findByRole("button", { name: "Tambah stamp" }));
      await waitFor(() => expect(shownCount()).toBe("11"));
      expect(screen.queryByText(BRONZE_BANNER)).not.toBeInTheDocument();

      await act(async () => {
        vi.advanceTimersByTime(6100);
      });

      // Reaching Gold with no reward set for 30 still names the new tier, not the old one.
      actions.addStamp.mockResolvedValueOnce(stampResult(30, 2, 3, null));
      fireEvent.click(await screen.findByRole("button", { name: "Tambah stamp" }));
      expect(await screen.findByText("Rina naik ke Gold.")).toBeInTheDocument();
      expect(screen.queryByText(BRONZE_BANNER)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  test("undo clears the banner of the stamp it removes", async () => {
    await openRina(9);
    actions.addStamp.mockResolvedValueOnce(stampResult(10, 0, 1, "Treatment gratis"));
    actions.voidStamp.mockResolvedValueOnce({ status: "ok", memberId: MEMBER_ID, summary: summary(9) });
    fireEvent.click(screen.getByRole("button", { name: "Tambah stamp" }));
    expect(await screen.findByText(BRONZE_BANNER)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Batalkan" }));
    await waitFor(() => expect(shownCount()).toBe("9"));
    expect(screen.queryByText(BRONZE_BANNER)).not.toBeInTheDocument();
  });

  test("says Koneksi putus only when the request itself failed", async () => {
    const stampRetry = () => {
      const alert = screen
        .getAllByRole("alert")
        .find((node) => node.textContent?.includes("Stamp belum tersimpan"));
      if (!alert) throw new Error("no stamp error shown");
      return within(alert).getByRole("button", { name: "Coba lagi" });
    };
    await openRina(0);

    actions.addStamp.mockResolvedValueOnce({ status: "invalid_service" });
    fireEvent.click(screen.getByRole("button", { name: "Tambah stamp" }));
    expect(
      await screen.findByText("Stamp belum tersimpan. Treatment ini udah nggak aktif. Pilih treatment lain."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Koneksi putus/)).not.toBeInTheDocument();

    actions.addStamp.mockResolvedValueOnce({ status: "invalid" });
    fireEvent.click(stampRetry());
    expect(await screen.findByText(/Data member atau treatment nggak valid/)).toBeInTheDocument();

    actions.addStamp.mockResolvedValueOnce({ status: "error" });
    fireEvent.click(stampRetry());
    expect(await screen.findByText(/Server lagi bermasalah/)).toBeInTheDocument();

    actions.addStamp.mockRejectedValueOnce(new Error("An unexpected response was received from the server."));
    fireEvent.click(stampRetry());
    await waitFor(() => expect(actions.addStamp).toHaveBeenCalledTimes(4));
    expect(await screen.findByText(/Server lagi bermasalah/)).toBeInTheDocument();
    expect(screen.queryByText(/Koneksi putus/)).not.toBeInTheDocument();

    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      actions.addStamp.mockRejectedValueOnce(new Error("offline"));
      fireEvent.click(stampRetry());
      expect(await screen.findByText("Stamp belum tersimpan. Koneksi putus.")).toBeInTheDocument();
    } finally {
      onLine.mockRestore();
    }

    actions.addStamp.mockRejectedValueOnce(new Error("An unexpected response was received from the server."));
    fireEvent.click(stampRetry());
    expect(await screen.findByText(/Server lagi bermasalah/)).toBeInTheDocument();

    actions.addStamp.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    fireEvent.click(stampRetry());
    expect(await screen.findByText("Stamp belum tersimpan. Koneksi putus.")).toBeInTheDocument();
  });

  test("shows the full phone on the member card, not a masked number", async () => {
    await openRina(9);
    expect(screen.getByText(/\+62 812 3456 4471/)).toBeInTheDocument();
    expect(screen.queryByText(/····/)).not.toBeInTheDocument();
  });

  test("puts Pengaturan member in the page header, not on the member card", async () => {
    const user = userEvent.setup();
    await openRina(9);
    await user.click(screen.getByRole("button", { name: "Pengaturan member" }));
    await user.click(await screen.findByRole("menuitem", { name: "Pengaturan member" }));
    expect(routerPush).toHaveBeenCalledWith("/admin/members/settings");
    await user.click(screen.getByRole("button", { name: "Menu member" }));
    expect(await screen.findByRole("menuitem", { name: "Kirim link kartu" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Pengaturan member" })).not.toBeInTheDocument();
  });
});

describe("MembersClient name search", () => {
  test("searching dinda calls searchMembers and does not show the QR rejected banner", async () => {
    actions.searchMembers.mockResolvedValue({
      status: "ok",
      members: [
        {
          id: MEMBER_ID,
          name: "Dinda Salsabilla",
          phone: "6282212347221",
          memberCode: "7KQ2X9",
        },
        {
          id: "22222222-2222-4222-8222-222222222222",
          name: "Dinda Lestari",
          phone: "6281211112222",
          memberCode: "8LM3Y0",
        },
      ],
    });
    render(
      <ToastProvider>
        <MembersClient initialRecent={[]} services={[{ id: SERVICE_ID, name: "Body Massage", duration: 60 }]} />
      </ToastProvider>,
    );
    const input = screen.getByLabelText("Nama atau nomor HP member");
    fireEvent.change(input, { target: { value: "dinda" } });
    fireEvent.submit(input.closest("form")!);
    expect(await screen.findByText("Dinda Salsabilla")).toBeInTheDocument();
    expect(actions.searchMembers).toHaveBeenCalledWith({ q: "dinda" });
    expect(actions.findMember).not.toHaveBeenCalled();
    expect(screen.queryByText("QR ini bukan kartu member Kalanara")).not.toBeInTheDocument();
    expect(screen.getByText("+62 822 1234 7221")).toBeInTheDocument();

    actions.getMember.mockResolvedValueOnce({ status: "ok", summary: { ...summary(4), name: "Dinda Salsabilla", phone: "6282212347221" } });
    fireEvent.click(screen.getByRole("button", { name: /Dinda Salsabilla/ }));
    expect(await screen.findByRole("heading", { name: "Dinda Salsabilla" })).toBeInTheDocument();
    expect(actions.getMember).toHaveBeenCalledWith(MEMBER_ID);
  });

  test("a phone lookup still uses findMember", async () => {
    actions.findMember.mockResolvedValue({ status: "not_found", scan: { kind: "phone", phone: "6281234567890" } });
    render(
      <ToastProvider>
        <MembersClient initialRecent={[]} services={[{ id: SERVICE_ID, name: "Body Massage", duration: 60 }]} />
      </ToastProvider>,
    );
    const input = screen.getByLabelText("Nama atau nomor HP member");
    fireEvent.change(input, { target: { value: "81234567890" } });
    fireEvent.submit(input.closest("form")!);
    expect(await screen.findByText("Nomor ini belum terdaftar.")).toBeInTheDocument();
    expect(actions.findMember).toHaveBeenCalledWith({
      scan: "81234567890",
      origin: expect.any(String),
    });
    expect(actions.searchMembers).not.toHaveBeenCalled();
  });

  test("a failed name search resets the Cari button and does not show the QR banner", async () => {
    actions.searchMembers.mockResolvedValue({ status: "error" });
    render(
      <ToastProvider>
        <MembersClient initialRecent={[]} services={[{ id: SERVICE_ID, name: "Body Massage", duration: 60 }]} />
      </ToastProvider>,
    );
    const input = screen.getByLabelText("Nama atau nomor HP member");
    fireEvent.change(input, { target: { value: "dinda" } });
    fireEvent.submit(input.closest("form")!);
    expect(await screen.findByText("Pencarian gagal. Coba lagi.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cari" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Mencari…" })).not.toBeInTheDocument();
    expect(screen.queryByText("QR ini bukan kartu member Kalanara")).not.toBeInTheDocument();
  });

  test("a rejected name search also re-enables search and QR", async () => {
    actions.searchMembers.mockRejectedValue(new Error("network"));
    render(
      <ToastProvider>
        <MembersClient initialRecent={[]} services={[{ id: SERVICE_ID, name: "Body Massage", duration: 60 }]} />
      </ToastProvider>,
    );
    const input = screen.getByLabelText("Nama atau nomor HP member");
    fireEvent.change(input, { target: { value: "dinda" } });
    fireEvent.submit(input.closest("form")!);
    expect(await screen.findByText("Pencarian gagal. Coba lagi.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cari" })).toBeEnabled();
    expect(screen.queryByText("QR ini bukan kartu member Kalanara")).not.toBeInTheDocument();
  });

  test("a failed getMember on a single name match re-enables search", async () => {
    actions.searchMembers.mockResolvedValue({
      status: "ok",
      members: [
        {
          id: MEMBER_ID,
          name: "Dinda Salsabilla",
          phone: "6282212347221",
          memberCode: "7KQ2X9",
        },
      ],
    });
    actions.getMember.mockResolvedValue({ status: "error" });
    render(
      <ToastProvider>
        <MembersClient initialRecent={[]} services={[{ id: SERVICE_ID, name: "Body Massage", duration: 60 }]} />
      </ToastProvider>,
    );
    const input = screen.getByLabelText("Nama atau nomor HP member");
    fireEvent.change(input, { target: { value: "dinda" } });
    fireEvent.submit(input.closest("form")!);
    expect(await screen.findByText("Kartu member gagal dibuka. Coba lagi.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cari" })).toBeEnabled();
    expect(screen.queryByRole("heading", { name: "Dinda Salsabilla" })).not.toBeInTheDocument();
  });

  test("a rejected getMember on a single name match also re-enables search", async () => {
    actions.searchMembers.mockResolvedValue({
      status: "ok",
      members: [
        {
          id: MEMBER_ID,
          name: "Dinda Salsabilla",
          phone: "6282212347221",
          memberCode: "7KQ2X9",
        },
      ],
    });
    actions.getMember.mockRejectedValue(new Error("network"));
    render(
      <ToastProvider>
        <MembersClient initialRecent={[]} services={[{ id: SERVICE_ID, name: "Body Massage", duration: 60 }]} />
      </ToastProvider>,
    );
    const input = screen.getByLabelText("Nama atau nomor HP member");
    fireEvent.change(input, { target: { value: "dinda" } });
    fireEvent.submit(input.closest("form")!);
    expect(await screen.findByText("Kartu member gagal dibuka. Coba lagi.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cari" })).toBeEnabled();
  });

  test("a stale name-search response does not replace a newer submitted result", async () => {
    const first = deferred<{
      status: "ok";
      members: Array<{ id: string; name: string; phone: string; memberCode: string }>;
    }>();
    actions.searchMembers
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce({
        status: "ok",
        members: [
          {
            id: MEMBER_ID,
            name: "Dinda Salsabilla",
            phone: "6282212347221",
            memberCode: "7KQ2X9",
          },
          {
            id: "22222222-2222-4222-8222-222222222222",
            name: "Dinda Lestari",
            phone: "6281211112222",
            memberCode: "8LM3Y0",
          },
        ],
      });
    render(
      <ToastProvider>
        <MembersClient initialRecent={[]} services={[{ id: SERVICE_ID, name: "Body Massage", duration: 60 }]} />
      </ToastProvider>,
    );
    const input = screen.getByLabelText("Nama atau nomor HP member");
    const form = input.closest("form")!;
    fireEvent.change(input, { target: { value: "din" } });
    fireEvent.submit(form);
    fireEvent.change(input, { target: { value: "dinda" } });
    fireEvent.submit(form);
    expect(await screen.findByText("Dinda Salsabilla")).toBeInTheDocument();
    expect(screen.getByText("Dinda Lestari")).toBeInTheDocument();

    await act(async () => {
      first.resolve({
        status: "ok",
        members: [
          {
            id: "33333333-3333-4333-8333-333333333333",
            name: "Dini Other",
            phone: "6281299990000",
            memberCode: "9NP4Z1",
          },
        ],
      });
      await first.promise;
    });
    expect(screen.queryByText("Dini Other")).not.toBeInTheDocument();
    expect(screen.getByText("Dinda Salsabilla")).toBeInTheDocument();
  });

  test("submit cancels a pending debounce so it does not search again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      actions.searchMembers.mockResolvedValue({
        status: "ok",
        members: [
          {
            id: MEMBER_ID,
            name: "Dinda Salsabilla",
            phone: "6282212347221",
            memberCode: "7KQ2X9",
          },
          {
            id: "22222222-2222-4222-8222-222222222222",
            name: "Dinda Lestari",
            phone: "6281211112222",
            memberCode: "8LM3Y0",
          },
        ],
      });
      render(
        <ToastProvider>
          <MembersClient initialRecent={[]} services={[{ id: SERVICE_ID, name: "Body Massage", duration: 60 }]} />
        </ToastProvider>,
      );
      const input = screen.getByLabelText("Nama atau nomor HP member");
      fireEvent.change(input, { target: { value: "dinda" } });
      fireEvent.submit(input.closest("form")!);
      expect(await screen.findByText("Dinda Salsabilla")).toBeInTheDocument();
      expect(actions.searchMembers).toHaveBeenCalledTimes(1);
      await act(async () => {
        vi.advanceTimersByTime(400);
      });
      expect(actions.searchMembers).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("MembersClient directory", () => {
  test("shows Siap follow up and the full member list in the right pane", () => {
    const rina = listRow();
    const dinda = listRow({
      id: "22222222-2222-4222-8222-222222222222",
      name: "Dinda Salsabilla",
      phone: "6282212347221",
      stampCount: 8,
      nextMilestone: 10,
      nextRewardName: "Treatment gratis",
      lastVisitAt: "2026-11-18T04:00:00Z",
    });
    render(
      <ToastProvider>
        <MembersClient
          initialRecent={[]}
          members={{
            status: "ok",
            page: buildAdminPage([rina, dinda], 1, 2),
            followUp: { nearReward: [rina], frequent: [dinda] },
            milestones: [5, 10],
          }}
          services={[{ id: SERVICE_ID, name: "Body Massage", duration: 60 }]}
        />
      </ToastProvider>,
    );
    expect(screen.getByText("Siap follow up")).toBeInTheDocument();
    expect(screen.getByText("Deket reward")).toBeInTheDocument();
    expect(screen.getByText(/1 stamp lagi buat Totok gratis/)).toBeInTheDocument();
    expect(screen.getByText("Sering datang")).toBeInTheDocument();
    expect(screen.getByText("Semua member")).toBeInTheDocument();
    expect(screen.getAllByText("+62 812 3456 4471").length).toBeGreaterThan(0);
    expect(screen.queryByText("Scan QR member buat mulai")).not.toBeInTheDocument();
    expect(screen.queryByText(/····/)).not.toBeInTheDocument();
  });

  test("clicking a list row opens the member card, and back returns to the list", async () => {
    const rina = listRow();
    actions.getMember.mockResolvedValue({ status: "ok", summary: summary(4) });
    render(
      <ToastProvider>
        <MembersClient
          initialRecent={[]}
          members={{
            status: "ok",
            page: buildAdminPage([rina], 1, 1),
            followUp: { nearReward: [rina], frequent: [] },
            milestones: [5],
          }}
          services={[{ id: SERVICE_ID, name: "Body Massage", duration: 60 }]}
        />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Buka kartu Rina Maharani" }));
    expect(await screen.findByRole("button", { name: "Kembali ke daftar" })).toBeInTheDocument();
    expect(actions.getMember).toHaveBeenCalledWith(MEMBER_ID);
    expect(screen.getByText(/\+62 812 3456 4471/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Kembali ke daftar" }));
    expect(await screen.findByText("Semua member")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Kembali ke daftar" })).not.toBeInTheDocument();
    // The list renders on the server; going back re-renders it.
    expect(routerRefresh).toHaveBeenCalledTimes(1);
    expect(actions.listMembers).not.toHaveBeenCalled();
  });

  test("shows an empty state when there are no members", () => {
    render(
      <ToastProvider>
        <MembersClient
          initialRecent={[]}
          members={emptyListResult()}
          services={[{ id: SERVICE_ID, name: "Body Massage", duration: 60 }]}
        />
      </ToastProvider>,
    );
    expect(screen.getByText("Belum ada member")).toBeInTheDocument();
    expect(screen.queryByText("Siap follow up")).not.toBeInTheDocument();
  });

  test("typing in the list search moves the query into the URL", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      render(
        <ToastProvider>
          <MembersClient
            initialRecent={[]}
            members={emptyListResult()}
            services={[{ id: SERVICE_ID, name: "Body Massage", duration: 60 }]}
          />
        </ToastProvider>,
      );
      const input = document.getElementById("member-directory-search") as HTMLInputElement;
      fireEvent.change(input, { target: { value: "dinda" } });
      await act(async () => {
        vi.advanceTimersByTime(350);
      });
      expect(routerReplace).toHaveBeenCalledWith("/admin/members?query=dinda", { scroll: false });
      expect(actions.listMembers).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  test("a failed list load offers a retry that re-renders the page", () => {
    render(
      <ToastProvider>
        <MembersClient
          initialRecent={[]}
          members={null}
          services={[{ id: SERVICE_ID, name: "Body Massage", duration: 60 }]}
        />
      </ToastProvider>,
    );
    expect(screen.getByText("Daftar member gagal dimuat")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(routerRefresh).toHaveBeenCalledTimes(1);
  });
});

describe("MembersClient deep link and purchases", () => {
  test("shows the member the server resolved from ?member= without fetching it again", async () => {
    render(
      <ToastProvider>
        <MembersClient
          initialRecent={[]}
          initialSummary={summary(4)}
          listHref="/admin/members?tier=1"
          services={[{ id: SERVICE_ID, name: "Body Massage", duration: 60 }]}
        />
      </ToastProvider>,
    );
    expect(screen.getByRole("heading", { name: "Rina Maharani" })).toBeInTheDocument();
    expect(actions.getMember).not.toHaveBeenCalled();
    expect(actions.findMember).not.toHaveBeenCalled();
    expect(await screen.findByText("Riwayat beli voucher")).toBeInTheDocument();
    expect(await screen.findByText("Belum pernah beli voucher online.")).toBeInTheDocument();
    expect(getBuyerOrders).toHaveBeenCalledWith("6281234564471");

    // Back drops ?member= but keeps the list filters.
    fireEvent.click(screen.getByRole("button", { name: "Kembali ke daftar" }));
    expect(routerReplace).toHaveBeenCalledWith("/admin/members?tier=1", { scroll: false });
  });

  test("says so when the ?member= link did not open a member", () => {
    render(
      <ToastProvider>
        <MembersClient
          initialRecent={[]}
          memberLinkFailed
          members={emptyListResult()}
          services={[{ id: SERVICE_ID, name: "Body Massage", duration: 60 }]}
        />
      </ToastProvider>,
    );
    expect(screen.getByText(/Kartu member dari link gagal dibuka/)).toBeInTheDocument();
    expect(screen.getByText("Semua member")).toBeInTheDocument();
  });
});

describe("MembersClient edit member", () => {
  test("opens the edit dialog for Manager+ and toasts after a successful save", async () => {
    const next = summary(4);
    next.name = "Rina M";
    actions.updateMember.mockResolvedValueOnce({ status: "ok", summary: next });
    await openRina(4);

    fireEvent.click(screen.getByRole("button", { name: "Edit data" }));
    expect(screen.getByRole("heading", { name: "Edit data member" })).toBeInTheDocument();
    expect(screen.getByText(/jendela diskon ultah ikut pindah/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Nama panggilan"), {
      target: { value: "Rina M" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Simpan" }));

    expect(await screen.findByText("Data member tersimpan.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Rina M" })).toBeInTheDocument();
  });

  test("hides Edit data when the cashier cannot manage settings", async () => {
    hasPermission.mockImplementation((permission?: string) => permission !== AdminPermission.MEMBERS_SETTINGS);
    await openRina(4);
    expect(hasPermission).toHaveBeenCalledWith(AdminPermission.MEMBERS_SETTINGS);
    expect(screen.queryByRole("button", { name: "Edit data" })).not.toBeInTheDocument();
    expect(actions.listMemberProfileAudit).not.toHaveBeenCalled();
  });

  test("shows riwayat perubahan once the audit list loads", async () => {
    actions.listMemberProfileAudit.mockResolvedValueOnce({
      status: "ok",
      rows: [
        {
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          field: "name",
          oldValue: "Rina",
          newValue: "Rina Maharani",
          changedByEmail: "manager@kalanaraspa.com",
          changedByRole: "MANAGER",
          createdAt: "2026-11-25T03:00:00Z",
        },
      ],
    });
    await openRina(4);
    expect(actions.listMemberProfileAudit).toHaveBeenCalledWith(MEMBER_ID);
    expect(await screen.findByText("Riwayat perubahan")).toBeInTheDocument();
    expect(screen.getByText(/Nama: Rina → Rina Maharani/)).toBeInTheDocument();
  });
});
