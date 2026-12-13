import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import { PurchasesClient } from "@/components/admin/purchases-client";
import { ToastProvider } from "@/context/ToastContext";
import { updateOrderStatus } from "@/lib/actions/orders";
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
  clearAllOrdersHard: vi.fn(),
  updateOrderStatus: vi.fn(),
}));

vi.mock("@/lib/actions/voucher-resend", () => ({
  getVoucherDeliveryOverview: vi.fn(async () => ({ status: "ok", vouchers: [] })),
}));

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

  test("uses the unfiltered total for Clear All while the filtered page is empty", async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <PurchasesClient
          initialPage={{
            rows: [],
            page: 1,
            pageSize: 25,
            totalCount: 0,
            totalPages: 1,
          }}
          initialTotalCount={41}
          canUpdatePaymentStatus
          canDeletePurchases
        />
      </ToastProvider>,
    );

    const clearAll = screen.getByRole("button", {
      name: "Hapus semua penjualan",
    });
    expect(clearAll).toBeEnabled();

    await user.click(clearAll);

    expect(screen.getByText(/41 pembelian akan dihapus/)).toBeInTheDocument();
    expect(screen.getByText("0 pembelian")).toBeInTheDocument();
  });

  test("marks an order paid optimistically through the server action and locks pagination", async () => {
    const user = userEvent.setup();
    let resolveUpdate!: (value: boolean) => void;
    vi.mocked(updateOrderStatus).mockReturnValue(
      new Promise<boolean>((resolve) => {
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
          initialTotalCount={26}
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
      resolveUpdate(true);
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
    vi.mocked(updateOrderStatus).mockResolvedValue(false);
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
          initialTotalCount={1}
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
