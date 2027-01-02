import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/context/ToastContext";
import { VouchersClient } from "@/components/admin/vouchers-client";
import type { AdminPage } from "@/lib/actions/admin-pagination";
import {
  extendVoucher,
  getVoucherDetail,
  redeemVoucher,
  setVoucherArchived,
  voidVoucher,
} from "@/lib/actions/vouchers";
import type {
  AdminActionResult,
  VoucherAdminDetail,
  VoucherAdminListRow,
} from "@/lib/vouchers/admin";

const push = vi.fn();
const replace = vi.fn();
const refresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace, refresh }),
  usePathname: () => "/admin/vouchers",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/admin/dashboard-header", () => ({
  DashboardHeader: () => <div data-testid="dashboard-header" />,
}));

vi.mock("@/lib/actions/vouchers", () => ({
  redeemVoucher: vi.fn(),
  extendVoucher: vi.fn(),
  voidVoucher: vi.fn(),
  setVoucherArchived: vi.fn(),
  getVoucherDetail: vi.fn(),
}));

class MockIntersectionObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

class MockPointerEvent extends Event {
  button: number;
  ctrlKey: boolean;
  pointerType: string;

  constructor(type: string, props: PointerEventInit = {}) {
    super(type, props);
    this.button = props.button || 0;
    this.ctrlKey = props.ctrlKey || false;
    this.pointerType = props.pointerType || "mouse";
  }
}

window.IntersectionObserver =
  MockIntersectionObserver as unknown as typeof window.IntersectionObserver;
window.ResizeObserver =
  MockResizeObserver as unknown as typeof window.ResizeObserver;
window.PointerEvent = MockPointerEvent as unknown as typeof PointerEvent;
window.HTMLElement.prototype.scrollIntoView = vi.fn();
window.HTMLElement.prototype.hasPointerCapture = vi.fn();
window.HTMLElement.prototype.releasePointerCapture = vi.fn();

Object.assign(navigator, {
  clipboard: {
    writeText: vi.fn(),
  },
});

function voucher(overrides: Partial<VoucherAdminListRow> = {}): VoucherAdminListRow {
  return {
    id: "voucher-1",
    code: "KSP-2026-ACTIVE01",
    recipient_name: "Ayu",
    recipient_email: "ayu@example.com",
    expiry_date: "2999-12-31T00:00:00.000Z",
    is_redeemed: false,
    status: "ACTIVE",
    amount: 550000,
    paid_amount: 500000,
    service_name: "Balinese Massage",
    service_duration: 90,
    session_count: 1,
    redeemed_session_count: 0,
    voided_at: null,
    void_reason: null,
    archived_at: null,
    order_id: "order-1",
    ...overrides,
  };
}

const used = voucher({
  id: "voucher-2",
  code: "KSP-2026-USED0002",
  recipient_name: "Citra",
  is_redeemed: true,
  status: "REDEEMED",
  redeemed_session_count: 1,
});
const bundle = voucher({
  id: "voucher-3",
  code: "KSP-2026-BUNDLE03",
  session_count: 3,
  redeemed_session_count: 1,
});

const detail: VoucherAdminDetail = {
  sessions: [
    { id: "s1", position: 1, name: "Hot Stone", duration: 90, redeemedAt: "2026-12-01T03:00:00Z", redeemedBy: "Sari" },
    { id: "s2", position: 2, name: "Facial", duration: 60, redeemedAt: null, redeemedBy: null },
    { id: "s3", position: 3, name: "Scrub", duration: 60, redeemedAt: null, redeemedBy: null },
  ],
  history: [
    {
      id: "e1",
      eventType: "redeemed",
      occurredAt: "2026-12-01T03:00:00Z",
      source: "panel",
      actorName: "Sari",
      reason: null,
      receiptKey: "NOTA-1",
      oldExpiryDate: null,
      newExpiryDate: null,
      sessionPosition: 1,
      sessionName: "Hot Stone",
    },
  ],
};

function renderComponent(rows: VoucherAdminListRow[] = [voucher(), used]) {
  const initialPage: AdminPage<VoucherAdminListRow> = {
    rows,
    page: 1,
    pageSize: 25,
    totalCount: rows.length,
    totalPages: 1,
  };

  return render(
    <ToastProvider>
      <VouchersClient
        initialPage={initialPage}
        initialSummary={{ active: 123, redeemed: 89, expired: 52, voided: 7, archived: 11 }}
      />
    </ToastProvider>,
  );
}

async function choose(user: ReturnType<typeof userEvent.setup>, code: string, item: string) {
  await user.click(screen.getByRole("button", { name: `Buka aksi untuk ${code}` }));
  await user.click(screen.getByRole("menuitem", { name: item }));
}

describe("VouchersClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(redeemVoucher).mockResolvedValue({ success: true, message: "Voucher redeemed" });
    vi.mocked(extendVoucher).mockResolvedValue({ success: true, message: "Diperpanjang" });
    vi.mocked(voidVoucher).mockResolvedValue({ success: true, message: "Voucher berhasil dibatalkan." });
    vi.mocked(getVoucherDetail).mockResolvedValue(detail);
  });

  it("renders global voucher summary counts supplied by the server", () => {
    renderComponent();

    for (const count of ["271", "123", "89", "52", "7", "11"]) {
      expect(screen.getByText(count)).toBeInTheDocument();
    }
  });

  it("filters archived vouchers through the URL", async () => {
    const user = userEvent.setup();
    renderComponent();
    await user.click(screen.getByRole("button", { name: /^Arsip\s*11/ }));
    expect(replace).toHaveBeenCalledWith("/admin/vouchers?status=ARCHIVED", { scroll: false });
  });

  it("offers no archive or delete for an active voucher", async () => {
    const user = userEvent.setup();
    renderComponent();
    await user.click(screen.getByRole("button", { name: "Buka aksi untuk KSP-2026-ACTIVE01" }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Tukarkan",
      "Perpanjang",
      "Batalkan",
    ]);
  });

  it("archives a voucher optimistically after confirmation without a client refresh", async () => {
    const user = userEvent.setup();
    let resolveArchive!: (value: AdminActionResult) => void;
    vi.mocked(setVoucherArchived).mockReturnValue(
      new Promise((resolve) => {
        resolveArchive = resolve;
      }),
    );

    renderComponent();
    await choose(user, "KSP-2026-USED0002", "Arsipkan");
    const dialog = within(screen.getByRole("alertdialog", { name: "Arsipkan voucher?" }));
    await user.click(dialog.getByRole("button", { name: "Arsipkan" }));

    expect(setVoucherArchived).toHaveBeenCalledWith("voucher-2", true);
    await waitFor(() => {
      expect(screen.queryByRole("link", { name: "KSP-2026-USED0002" })).not.toBeInTheDocument();
    });
    expect(dialog.getByRole("button", { name: "Arsipkan" })).toBeDisabled();

    await act(async () => {
      resolveArchive({ success: true, message: "Voucher berhasil diarsipkan." });
    });

    expect(await screen.findByText("Voucher berhasil diarsipkan.")).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it("takes a voucher out of the archive and restores the row on failure", async () => {
    const user = userEvent.setup();
    vi.mocked(setVoucherArchived).mockResolvedValue({ success: false, message: "Voucher tidak ditemukan." });

    renderComponent([{ ...used, archived_at: "2026-12-01T00:00:00Z" }]);
    await choose(user, "KSP-2026-USED0002", "Keluarkan dari arsip");
    const dialog = within(screen.getByRole("alertdialog"));
    await user.click(dialog.getByRole("button", { name: "Keluarkan dari arsip" }));

    expect(setVoucherArchived).toHaveBeenCalledWith("voucher-2", false);
    expect(await screen.findByText("Voucher tidak ditemukan.")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getAllByText("KSP-2026-USED0002").length).toBeGreaterThan(0);
    });
  });

  it("voids a voucher with an optional reason", async () => {
    const user = userEvent.setup();
    renderComponent();

    await choose(user, "KSP-2026-ACTIVE01", "Batalkan");
    await user.type(screen.getByLabelText("Alasan (opsional)"), "Salah beli");
    await user.click(screen.getByRole("button", { name: "Batalkan voucher" }));

    expect(voidVoucher).toHaveBeenCalledWith("voucher-1", "Salah beli");
    expect(await screen.findByText("Voucher berhasil dibatalkan.")).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows an error toast when voiding fails", async () => {
    const user = userEvent.setup();
    vi.mocked(voidVoucher).mockResolvedValue({ success: false, message: "Gagal membatalkan voucher." });
    renderComponent();

    await choose(user, "KSP-2026-ACTIVE01", "Batalkan");
    await user.click(screen.getByRole("button", { name: "Batalkan voucher" }));

    expect(voidVoucher).toHaveBeenCalledWith("voucher-1", undefined);
    expect(await screen.findByText("Gagal membatalkan voucher.")).toBeInTheDocument();
  });

  it("redeems a single treatment without loading sessions", async () => {
    const user = userEvent.setup();
    renderComponent();

    await choose(user, "KSP-2026-ACTIVE01", "Tukarkan");
    await user.click(screen.getByRole("button", { name: "Ya, tukarkan" }));

    expect(redeemVoucher).toHaveBeenCalledWith("KSP-2026-ACTIVE01");
    expect(getVoucherDetail).not.toHaveBeenCalled();
  });

  it("shows bundle progress and redeems the chosen session", async () => {
    const user = userEvent.setup();
    renderComponent([bundle]);
    expect(screen.getAllByText("1/3 sesi").length).toBeGreaterThan(0);

    await choose(user, "KSP-2026-BUNDLE03", "Tukarkan");
    const confirm = screen.getByRole("button", { name: "Ya, tukarkan" });
    expect(confirm).toBeDisabled();
    expect(await screen.findByRole("radio", { name: /Hot Stone/ })).toBeDisabled();

    // The mocked PointerEvent above breaks userEvent on native radios.
    fireEvent.click(screen.getByRole("radio", { name: /Scrub/ }));
    expect(screen.getByRole("radio", { name: /Scrub/ })).toBeChecked();
    expect(confirm).toBeEnabled();
    await user.click(confirm);

    expect(redeemVoucher).toHaveBeenCalledWith("KSP-2026-BUNDLE03", "s3");
  });

  it("shows sessions and history in the detail dialog", async () => {
    const user = userEvent.setup();
    renderComponent([bundle]);

    await user.click(screen.getByRole("button", { name: "Detail KSP-2026-BUNDLE03" }));
    const dialog = within(screen.getByRole("dialog", { name: "Detail voucher" }));

    expect(await dialog.findByText("Ditukarkan")).toBeInTheDocument();
    expect(dialog.getByText("Sesi 1: Hot Stone")).toBeInTheDocument();
    expect(dialog.getByText("Nota NOTA-1")).toBeInTheDocument();
    expect(dialog.getByText(/Sari · Panel kasir/)).toBeInTheDocument();
    expect(dialog.getByRole("link", { name: "Lihat penjualan" })).toHaveAttribute(
      "href",
      "/admin/purchases?order=order-1",
    );

    await user.click(dialog.getByRole("button", { name: "Tukarkan sesi 2: Facial" }));
    expect(await screen.findByRole("radio", { name: /Facial/ })).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Ya, tukarkan" }));
    expect(redeemVoucher).toHaveBeenCalledWith("KSP-2026-BUNDLE03", "s2");
  });

  it("retries loading the detail after a failure", async () => {
    const user = userEvent.setup();
    vi.mocked(getVoucherDetail).mockRejectedValueOnce(new Error("down"));
    renderComponent([bundle]);

    await user.click(screen.getByRole("button", { name: "Detail KSP-2026-BUNDLE03" }));
    await user.click(await screen.findByRole("button", { name: "Coba lagi" }));
    expect(await screen.findByText("Ditukarkan")).toBeInTheDocument();
  });
});
