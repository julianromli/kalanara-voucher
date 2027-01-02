import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import { PurchasesClient } from "@/components/admin/purchases-client";
import { ToastProvider } from "@/context/ToastContext";
import {
  getOrderStatusHistory,
  setOrderArchived,
  updateOrderStatus,
  type OrderStatusActionResult,
} from "@/lib/actions/orders";
import type { OrderWithVoucherItems } from "@/lib/database.types";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  search: "query=tidak-ada&status=COMPLETED",
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mocks.push,
    replace: mocks.replace,
    refresh: mocks.refresh,
  }),
  usePathname: () => "/admin/purchases",
  useSearchParams: () => new URLSearchParams(mocks.search),
}));

vi.mock("@/components/admin/dashboard-header", () => ({
  DashboardHeader: () => <div data-testid="dashboard-header" />,
}));

vi.mock("@/lib/actions/orders", () => ({
  deleteOrderHard: vi.fn(),
  setOrderArchived: vi.fn(),
  getOrderStatusHistory: vi.fn(async () => []),
  updateOrderStatus: vi.fn(),
}));

vi.mock("@/lib/actions/voucher-resend", () => ({
  getVoucherDeliveryOverview: vi.fn(async () => ({ status: "ok", vouchers: [] })),
}));

function order(overrides: Partial<OrderWithVoucherItems> = {}) {
  return {
    id: "order-9",
    customer_name: "Ayu",
    customer_email: "ayu@example.com",
    customer_phone: "08123456789",
    payment_order_id: "PAY-9",
    payment_status: "COMPLETED",
    total_amount: 250000,
    created_at: "2026-09-15T00:00:00.000Z",
    expired_at: null,
    archived_at: null,
    order_items: [],
    vouchers: null,
    ...overrides,
  } as unknown as OrderWithVoucherItems;
}

function renderOrders(rows: OrderWithVoucherItems[]) {
  mocks.search = "";
  render(
    <ToastProvider>
      <PurchasesClient
        initialPage={{ rows, page: 1, pageSize: 25, totalCount: rows.length, totalPages: 1 }}
        canUpdatePaymentStatus
        canDeletePurchases
      />
    </ToastProvider>,
  );
}

async function openMenu(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Buka aksi PAY-9" }));
  return screen.getAllByRole("menuitem").map((item) => item.textContent);
}

describe("PurchasesClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.search = "query=tidak-ada&status=COMPLETED";
    mocks.replace.mockImplementation((url: string) => {
      mocks.search = url.split("?")[1] ?? "";
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("has no clear-all action", () => {
    renderOrders([]);
    expect(screen.queryByRole("button", { name: /Hapus semua/ })).not.toBeInTheDocument();
    expect(screen.getByText("0 pembelian")).toBeInTheDocument();
  });

  test("offers only delete for a failed order", async () => {
    const user = userEvent.setup();
    renderOrders([order({ payment_status: "FAILED" })]);
    expect(await openMenu(user)).toEqual(["Detail", "Hapus"]);
  });

  test("marks an expired order and lets staff complete it", async () => {
    const user = userEvent.setup();
    vi.mocked(updateOrderStatus).mockResolvedValue({ success: true, warning: true, message: "Belum terkirim." });
    renderOrders([order({ payment_status: "FAILED", expired_at: "2026-09-17T00:00:00Z" })]);
    expect(within(screen.getByRole("table")).getByText("Kedaluwarsa")).toBeInTheDocument();

    expect(await openMenu(user)).toEqual(["Detail", "Tandai lunas", "Hapus"]);
    await user.click(screen.getByRole("menuitem", { name: "Tandai lunas" }));
    await user.click(screen.getByRole("button", { name: "Ya, tandai lunas" }));

    expect(updateOrderStatus).toHaveBeenCalledWith("order-9", "COMPLETED");
    expect(await screen.findByText("Belum terkirim.")).toBeInTheDocument();
  });

  test("refunds a paid order after warning that vouchers will be voided", async () => {
    const user = userEvent.setup();
    vi.mocked(updateOrderStatus).mockResolvedValue({ success: true, message: "Refund tercatat." });
    renderOrders([order()]);

    expect(await openMenu(user)).toEqual(["Detail", "Tandai refund", "Arsipkan"]);
    await user.click(screen.getByRole("menuitem", { name: "Tandai refund" }));
    expect(screen.getByText(/voucher yang belum dipakai akan dibatalkan/)).toBeInTheDocument();
    expect(updateOrderStatus).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText("Alasan (opsional)"), "Salah beli");
    await user.click(screen.getByRole("button", { name: "Ya, tandai refund" }));

    expect(updateOrderStatus).toHaveBeenCalledWith("order-9", "REFUNDED", "Salah beli");
    expect(await screen.findByText("Refund tercatat.")).toBeInTheDocument();
  });

  test("archives and unarchives paid orders", async () => {
    const user = userEvent.setup();
    vi.mocked(setOrderArchived).mockResolvedValue({ success: true, message: "Diarsipkan." });
    renderOrders([order({ payment_status: "REFUNDED", archived_at: "2026-10-01T00:00:00Z" })]);

    expect(await openMenu(user)).toEqual(["Detail", "Keluarkan dari arsip"]);
    await user.click(screen.getByRole("menuitem", { name: "Keluarkan dari arsip" }));
    expect(setOrderArchived).toHaveBeenCalledWith("order-9", false);
    expect(await screen.findByText("Diarsipkan.")).toBeInTheDocument();
  });

  test("shows the status history and actions in the detail view", async () => {
    const user = userEvent.setup();
    vi.mocked(getOrderStatusHistory).mockResolvedValueOnce([
      { id: "e1", fromStatus: "PENDING", toStatus: "COMPLETED", source: "admin", actorName: "Sari", reason: "Transfer manual", createdAt: "2026-09-15T03:00:00Z" },
    ]);
    renderOrders([order()]);

    await user.click(within(screen.getByRole("table")).getByRole("button", { name: "Detail" }));
    const dialog = within(screen.getByRole("dialog", { name: "Detail penjualan" }));
    expect(await dialog.findByText("Menunggu → Lunas")).toBeInTheDocument();
    expect(dialog.getByText("Transfer manual")).toBeInTheDocument();
    expect(dialog.getByText(/Sari · Admin · 15 September 2026, 10.00 WIB/)).toBeInTheDocument();

    await user.click(dialog.getByRole("button", { name: "Tandai refund" }));
    expect(screen.getByRole("dialog", { name: "Tandai refund?" })).toBeInTheDocument();
  });

  test("keeps a closed focused order closed after revalidation", async () => {
    const user = userEvent.setup();
    const page = (focusedOrder: OrderWithVoucherItems) => (
      <ToastProvider>
        <PurchasesClient
          initialPage={{ rows: [], page: 1, pageSize: 25, totalCount: 0, totalPages: 1 }}
          canUpdatePaymentStatus
          canDeletePurchases
          canResendVoucher
          focusedOrder={focusedOrder}
        />
      </ToastProvider>
    );
    const { rerender } = render(page(order()));
    await user.click(screen.getAllByRole("button", { name: "Tutup" })[0]);
    rerender(page(order()));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    rerender(page(order({ id: "order-10" })));
    expect(screen.getByRole("dialog", { name: "Detail penjualan" })).toBeInTheDocument();
  });

  test("marks an order paid optimistically through the server action and locks pagination", async () => {
    const user = userEvent.setup();
    let resolveUpdate!: (value: OrderStatusActionResult) => void;
    vi.mocked(updateOrderStatus).mockReturnValue(
      new Promise<OrderStatusActionResult>((resolve) => {
        resolveUpdate = resolve;
      }),
    );
    vi.stubGlobal("fetch", vi.fn());
    mocks.search = "status=PENDING&page=2";

    const pendingOrder = {
      id: "order-1",
      customer_name: "Pelanggan",
      customer_email: "pelanggan@example.com",
      customer_phone: "08123456789",
      payment_order_id: "PAY-1",
      payment_status: "PENDING",
      payment_provider: "scalev",
      payment_type: null,
      scalev_payment_method: null,
      scalev_order_id: null,
      scalev_pg_reference_id: null,
      payment_transaction_id: null,
      payment_transaction_time: null,
      total_amount: 250000,
      created_at: "2026-09-15T00:00:00.000Z",
      order_items: [],
      vouchers: null,
    } as unknown as OrderWithVoucherItems;

    render(
      <ToastProvider>
        <PurchasesClient
          initialPage={{
            rows: [pendingOrder],
            page: 2,
            pageSize: 25,
            totalCount: 26,
            totalPages: 2,
          }}
          canUpdatePaymentStatus
          canDeletePurchases
        />
      </ToastProvider>
    );

    await user.click(
      screen.getByRole("button", { name: "Buka aksi PAY-1" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Tandai lunas" }));
    await user.click(screen.getByRole("button", { name: "Ya, tandai lunas" }));

    expect(updateOrderStatus).toHaveBeenCalledWith("order-1", "COMPLETED");
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByText("Lunas")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sebelumnya" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Berikutnya" })).toBeDisabled();

    await act(async () => {
      resolveUpdate({ success: true, message: "Status pembayaran diperbarui." });
    });

    expect(
      await screen.findByText("Status pembayaran diperbarui."),
    ).toBeInTheDocument();
    // The action revalidates the page and the server clamps the page number:
    // the client neither refreshes nor navigates.
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  test("reverts the optimistic status when the update fails", async () => {
    const user = userEvent.setup();
    vi.mocked(updateOrderStatus).mockResolvedValue({
      success: false,
      message: "Gagal memperbarui status pembayaran.",
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.search = "";

    render(
      <ToastProvider>
        <PurchasesClient
          initialPage={{
            rows: [
              {
                id: "order-2",
                customer_name: "Tamu",
                customer_email: "tamu@example.com",
                customer_phone: "08123456789",
                payment_order_id: "PAY-2",
                payment_status: "PENDING",
                total_amount: 100000,
                created_at: "2026-09-15T00:00:00.000Z",
                order_items: [],
                vouchers: null,
              } as unknown as OrderWithVoucherItems,
            ],
            page: 1,
            pageSize: 25,
            totalCount: 1,
            totalPages: 1,
          }}
          canUpdatePaymentStatus
          canDeletePurchases={false}
        />
      </ToastProvider>
    );

    await user.click(screen.getByRole("button", { name: "Buka aksi PAY-2" }));
    await user.click(screen.getByRole("menuitem", { name: "Tandai lunas" }));
    await user.click(screen.getByRole("button", { name: "Ya, tandai lunas" }));

    expect(
      await screen.findByText("Gagal memperbarui status pembayaran."),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText("Lunas")).not.toBeInTheDocument();
    });
  });
});
