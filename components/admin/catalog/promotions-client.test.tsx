import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PromotionsClient } from "@/components/admin/catalog/promotions-client";
import { savePromotion, setPromotionActiveState } from "@/lib/actions/promotions";
import type { AdminPromotion, PromotionService } from "@/lib/catalog/types";

const showToast = vi.hoisted(() => vi.fn());
vi.mock("@/context/ToastContext", () => ({ useToast: () => ({ showToast }) }));
vi.mock("@/components/admin/dashboard-header", () => ({ DashboardHeader: () => null }));
vi.mock("@/lib/actions/promotions", () => ({ savePromotion: vi.fn(), setPromotionActiveState: vi.fn() }));
vi.mock("@/components/ui/date-time-picker", async (original) => {
  const actual = await original<typeof import("@/components/ui/date-time-picker")>();
  return {
    ...actual,
    DateTimePicker: ({ id, value, onChange }: { id: string; value?: Date; onChange: (d?: Date) => void }) => (
      <input
        id={id}
        value={value ? actual.formatDateTimeLocal(value) : ""} // pragma: allowlist secret
        onChange={(event) => onChange(actual.parseDateTimeLocal(event.target.value))} // pragma: allowlist secret
      />
    ),
  };
});

const service = (id: string, name: string, base_price: number, is_active = true): PromotionService => ({
  id, name, base_price, is_active, kind: "single", duration: 90, category_name: "Massage",
});
const services = [service("a", "Me Time", 200000), service("b", "Deep Sleep", 300000), service("c", "Lama", 100000, false)];
const promotion: AdminPromotion = {
  id: "p1",
  name: "Flash Sale",
  starts_at: "2099-01-01T17:00:30+00:00",
  ends_at: "2099-01-04T16:59:00+00:00",
  is_active: true,
  status: "running",
  prices: [{ service_id: "a", sale_price: 180000 }],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(savePromotion).mockResolvedValue({ ok: true, data: { id: "p2" } });
  vi.mocked(setPromotionActiveState).mockResolvedValue({ ok: true, data: { id: "p1" } });
});

describe("PromotionsClient", () => {
  it("lists promotions in WIB and filters by status", async () => {
    render(<PromotionsClient promotions={[promotion]} services={services} />);
    const row = within(screen.getByRole("row", { name: /Flash Sale/ }));
    expect(row.getByText("Berlangsung")).toBeInTheDocument();
    expect(row.getByText("10%")).toBeInTheDocument();
    expect(row.getByText(/2 Jan 2099.*00[.:]00 WIB/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Terjadwal/ }));
    expect(screen.getByText("Tidak ada promosi dengan status ini")).toBeInTheDocument();
  });

  it("creates a promotion with the percentage helper", async () => {
    render(<PromotionsClient promotions={[]} services={services} />);
    await userEvent.click(screen.getByRole("button", { name: "Tambah Promosi" }));
    expect(screen.queryByText("Lama")).toBeNull();

    fireEvent.change(screen.getByLabelText("Nama promosi"), { target: { value: "Promo 2.2" } });
    fireEvent.change(screen.getByLabelText("Mulai (WIB)"), { target: { value: "2099-02-02T08:00" } });
    fireEvent.change(screen.getByLabelText("Selesai (WIB)"), { target: { value: "2099-02-03T23:59" } });
    await userEvent.click(screen.getByRole("button", { name: "Pilih semua" }));
    fireEvent.change(screen.getByLabelText("Diskon (%)"), { target: { value: "20" } });
    await userEvent.click(screen.getByRole("button", { name: "Terapkan ke 2 layanan" }));
    expect(screen.getByLabelText("Harga promo Me Time")).toHaveValue(160000);

    fireEvent.change(screen.getByLabelText("Harga promo Deep Sleep"), { target: { value: "300000" } });
    await userEvent.click(screen.getByRole("button", { name: "Buat Promosi" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Deep Sleep");
    expect(savePromotion).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Harga promo Deep Sleep"), { target: { value: "250000" } });
    await userEvent.click(screen.getByRole("checkbox", { name: /Promosi aktif/ }));
    await userEvent.click(screen.getByRole("button", { name: "Buat Promosi" }));
    await waitFor(() =>
      expect(savePromotion).toHaveBeenCalledWith(null, {
        name: "Promo 2.2",
        starts_at: "2099-02-02T01:00:00.000Z",
        ends_at: "2099-02-03T16:59:00.000Z",
        is_active: false,
        prices: [
          { service_id: "a", sale_price: 160000 },
          { service_id: "b", sale_price: 250000 },
        ],
      })
    );
  });

  it("edits a promotion and shows server errors", async () => {
    vi.mocked(savePromotion).mockResolvedValue({ ok: false, error: "Promosi tidak ditemukan." });
    render(<PromotionsClient promotions={[promotion]} services={services} />);
    await userEvent.click(screen.getByRole("button", { name: "Ubah Flash Sale" }));
    expect(screen.getByLabelText("Mulai (WIB)")).toHaveValue("2099-01-02T00:00");
    await userEvent.click(screen.getByRole("button", { name: "Simpan Perubahan" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Promosi tidak ditemukan.");
    expect(savePromotion).toHaveBeenCalledWith("p1", expect.objectContaining({ starts_at: "2099-01-01T17:00:30.000Z" }));
  });

  it("deactivates a promotion", async () => {
    render(<PromotionsClient promotions={[promotion]} services={services} />);
    await userEvent.click(screen.getByRole("button", { name: "Nonaktifkan Flash Sale" }));
    expect(setPromotionActiveState).toHaveBeenCalledWith("p1", false);
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Promosi dinonaktifkan.", "success"));
  });
});
