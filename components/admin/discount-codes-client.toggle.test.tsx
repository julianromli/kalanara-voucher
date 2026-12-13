import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { DiscountCodesClient } from "@/components/admin/discount-codes-client";
import { ToastProvider } from "@/context/ToastContext";
import { setDiscountCodeActiveState } from "@/lib/actions/discount-codes";
import type { DiscountCode } from "@/lib/database.types";

vi.mock("@/components/admin/dashboard-header", () => ({
  DashboardHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));

vi.mock("@/lib/actions/discount-codes", () => ({
  createDiscountCode: vi.fn(),
  updateDiscountCode: vi.fn(),
  setDiscountCodeActiveState: vi.fn(),
}));

const code = {
  id: "code-1",
  code: "SPA10",
  discount_type: "PERCENTAGE",
  discount_value: 10,
  is_active: true,
  starts_at: null,
  ends_at: null,
  max_total_uses: null,
  max_uses_per_customer: null,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
  successful_redemption_count: 2,
} as unknown as DiscountCode & { successful_redemption_count: number };

function renderClient() {
  return render(
    <ToastProvider>
      <DiscountCodesClient initialDiscountCodes={[code]} />
    </ToastProvider>,
  );
}

describe("DiscountCodesClient active toggle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test("shows the new state optimistically while the action runs", async () => {
    const user = userEvent.setup();
    let resolveToggle!: (value: DiscountCode) => void;
    vi.mocked(setDiscountCodeActiveState).mockReturnValue(
      new Promise((resolve) => {
        resolveToggle = resolve;
      }),
    );
    renderClient();

    expect(screen.getByRole("heading", { name: "Kode Promo" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Nonaktifkan" }));

    expect(setDiscountCodeActiveState).toHaveBeenCalledWith("code-1", false);
    expect(screen.getByText("Nonaktif")).toBeInTheDocument();

    await act(async () => {
      resolveToggle({ ...code, is_active: false });
    });

    expect(await screen.findByText("Kode diskon dinonaktifkan.")).toBeInTheDocument();
  });

  test("reverts when the action fails", async () => {
    const user = userEvent.setup();
    vi.mocked(setDiscountCodeActiveState).mockRejectedValue(
      new Error("Kode diskon tidak ditemukan."),
    );
    renderClient();

    await user.click(screen.getByRole("button", { name: "Nonaktifkan" }));

    expect(await screen.findByText("Kode diskon tidak ditemukan.")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Nonaktifkan" })).toBeEnabled();
    });
  });
});
