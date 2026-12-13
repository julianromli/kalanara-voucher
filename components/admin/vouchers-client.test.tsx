import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/context/ToastContext";
import { VouchersClient } from "@/components/admin/vouchers-client";
import type { AdminPage } from "@/lib/actions/admin-pagination";
import {
  deleteVoucher,
  extendVoucher,
  redeemVoucher,
  type VoucherAdminListRow,
  voidVoucher,
} from "@/lib/actions/vouchers";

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
  deleteVoucher: vi.fn(),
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

const serviceRow = {
  name: "Balinese Massage",
  duration: 90,
} as const;

const initialVouchers: VoucherAdminListRow[] = [
  {
    id: "voucher-1",
    code: "KSP-2026-ACTIVE01",
    recipient_name: "Ayu",
    recipient_email: "ayu@example.com",
    expiry_date: "2026-12-31T00:00:00.000Z",
    is_redeemed: false,
    amount: 550000,
    services: serviceRow,
  },
  {
    id: "voucher-2",
    code: "KSP-2026-USED0002",
    recipient_name: "Citra",
    recipient_email: "citra@example.com",
    expiry_date: "2026-12-31T00:00:00.000Z",
    is_redeemed: true,
    amount: 550000,
    services: serviceRow,
  },
];

function renderComponent() {
  const initialPage: AdminPage<VoucherAdminListRow> = {
    rows: initialVouchers,
    page: 1,
    pageSize: 25,
    totalCount: initialVouchers.length,
    totalPages: 1,
  };

  return render(
    <ToastProvider>
      <VouchersClient
        initialPage={initialPage}
        initialSummary={{ active: 123, redeemed: 89, expired: 52 }}
      />
    </ToastProvider>,
  );
}

describe("VouchersClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(redeemVoucher).mockResolvedValue({
      success: true,
      message: "Voucher redeemed",
    });
    vi.mocked(extendVoucher).mockResolvedValue(true);
    vi.mocked(voidVoucher).mockResolvedValue(true);
  });

  it("renders global voucher summary counts supplied by the server", () => {
    renderComponent();

    expect(screen.getByText("264")).toBeInTheDocument();
    expect(screen.getByText("123")).toBeInTheDocument();
    expect(screen.getByText("89")).toBeInTheDocument();
    expect(screen.getByText("52")).toBeInTheDocument();
  });

  it("removes a voucher optimistically after confirmation without a client refresh", async () => {
    const user = userEvent.setup();
    let resolveDelete!: (value: Awaited<ReturnType<typeof deleteVoucher>>) => void;
    vi.mocked(deleteVoucher).mockReturnValue(
      new Promise((resolve) => {
        resolveDelete = resolve;
      }),
    );

    renderComponent();

    await user.click(
      screen.getByRole("button", {
        name: "Buka aksi untuk KSP-2026-ACTIVE01",
      }),
    );

    expect(
      screen.getByRole("menuitem", { name: "Tukarkan" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "Hapus" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("menuitem", { name: "Hapus" }));

    expect(
      screen.getByRole("alertdialog", { name: "Hapus voucher permanen?" }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Hapus permanen" }),
    );

    expect(deleteVoucher).toHaveBeenCalledWith("voucher-1");
    await waitFor(() => {
      expect(
        screen.queryByRole("link", { name: "KSP-2026-ACTIVE01" }),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Hapus permanen" })).toBeDisabled();

    await act(async () => {
      resolveDelete({
        success: true,
        message: "Voucher berhasil dihapus permanen.",
        detachedOrderCount: 1,
        deletedReviewCount: 0,
        deletedVoucherCount: 1,
      });
    });

    expect(
      await screen.findByText("Voucher berhasil dihapus permanen."),
    ).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it("voids a voucher with an Indonesian confirmation toast", async () => {
    const user = userEvent.setup();
    renderComponent();

    await user.click(
      screen.getByRole("button", {
        name: "Buka aksi untuk KSP-2026-ACTIVE01",
      }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Batalkan" }));
    await user.click(screen.getByRole("button", { name: "Batalkan voucher" }));

    expect(voidVoucher).toHaveBeenCalledWith("voucher-1");
    expect(
      await screen.findByText("Voucher berhasil dibatalkan."),
    ).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("shows an error toast when voiding fails", async () => {
    const user = userEvent.setup();
    vi.mocked(voidVoucher).mockResolvedValue(false);
    renderComponent();

    await user.click(
      screen.getByRole("button", {
        name: "Buka aksi untuk KSP-2026-ACTIVE01",
      }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Batalkan" }));
    await user.click(screen.getByRole("button", { name: "Batalkan voucher" }));

    expect(
      await screen.findByText("Gagal membatalkan voucher."),
    ).toBeInTheDocument();
  });

  it("restores the voucher row when permanent delete fails", async () => {
    const user = userEvent.setup();
    vi.mocked(deleteVoucher).mockResolvedValue({
      success: false,
      message: "Voucher tidak ditemukan.",
      detachedOrderCount: 0,
      deletedReviewCount: 0,
      deletedVoucherCount: 0,
    });

    renderComponent();

    await user.click(
      screen.getByRole("button", {
        name: "Buka aksi untuk KSP-2026-ACTIVE01",
      }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Hapus" }));
    await user.click(
      screen.getByRole("button", { name: "Hapus permanen" }),
    );

    await waitFor(() => {
      expect(deleteVoucher).toHaveBeenCalledWith("voucher-1");
    });

    expect(
      await screen.findByText("Voucher tidak ditemukan."),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getAllByText("KSP-2026-ACTIVE01").length).toBeGreaterThan(0);
    });
  });
});
