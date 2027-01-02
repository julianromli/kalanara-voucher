import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { ToastProvider } from "@/context/ToastContext";
import { SettingsClient } from "@/components/admin/settings-client";
import { VOUCHER_DEFAULT_EXPIRATION_DAYS_KEY } from "@/lib/payment/voucher-expiry";

const {
  refreshMock,
  updateSiteSettingMock,
  updateAppSettingsMock,
} = vi.hoisted(() => ({
  updateAppSettingsMock: vi.fn(),
  refreshMock: vi.fn(),
  updateSiteSettingMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: refreshMock }),
}));

vi.mock("@/components/admin/dashboard-header", () => ({
  DashboardHeader: () => <div data-testid="dashboard-header" />,
}));

vi.mock("@/lib/actions/app-settings", () => ({
  updateAppSettings: updateAppSettingsMock,
}));

vi.mock("@/lib/actions/crm", () => ({
  updateSiteSetting: updateSiteSettingMock,
}));


function renderSettings(
  props?: Partial<Parameters<typeof SettingsClient>[0]>
) {
  return render(
    <ToastProvider>
      <SettingsClient
        initialVoucherExpiration={90}
        {...props}
      />
    </ToastProvider>
  );
}

describe("SettingsClient voucher expiration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateSiteSettingMock.mockResolvedValue({
      key: VOUCHER_DEFAULT_EXPIRATION_DAYS_KEY,
      value: "60",
    });
  });

  test("loads the persisted expiration days", () => {
    renderSettings();


    expect(screen.getByLabelText("Masa berlaku bawaan (hari)")).toHaveValue(90);
    expect(
      screen.getByText(/Voucher baru kedaluwarsa setelah jumlah hari ini/)
    ).toBeInTheDocument();
  });

  test("saves voucher expiration through updateSiteSetting", async () => {
    renderSettings();

    fireEvent.change(screen.getByLabelText("Masa berlaku bawaan (hari)"), {
      target: { value: "60" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Simpan perubahan" }));

    await waitFor(() => {
      expect(updateSiteSettingMock).toHaveBeenCalledWith(
        VOUCHER_DEFAULT_EXPIRATION_DAYS_KEY,
        "60"
      );
    });
    // updateSiteSetting revalidates /admin/settings; no client refresh.
    expect(refreshMock).not.toHaveBeenCalled();
    expect(
      await screen.findByText("Masa berlaku voucher berhasil disimpan.")
    ).toBeInTheDocument();
  });

  test("does not fake-save invalid expiration days", async () => {
    renderSettings();

    fireEvent.change(screen.getByLabelText("Masa berlaku bawaan (hari)"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Simpan perubahan" }));

    await waitFor(() => {
      expect(
        screen.getByText("Gagal menyimpan masa berlaku voucher.")
      ).toBeInTheDocument();
    });
    expect(updateSiteSettingMock).not.toHaveBeenCalled();
  });

  test("rejects fractional expiration days instead of truncating them", async () => {
    renderSettings();

    fireEvent.change(screen.getByLabelText("Masa berlaku bawaan (hari)"), {
      target: { value: "90.5" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Simpan perubahan" }));

    await waitFor(() => {
      expect(
        screen.getByText("Gagal menyimpan masa berlaku voucher.")
      ).toBeInTheDocument();
    });
    expect(updateSiteSettingMock).not.toHaveBeenCalled();
  });

  test("only offers the voucher expiration setting (no unsaved mock tabs)", () => {
    renderSettings();

    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(screen.queryByText(/Business Hours|Email Templates|Payment Methods/)).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  test("disables save when the expiration setting failed to load", () => {
    renderSettings({ voucherExpirationLoadError: true });

    const saveButton = screen.getByRole("button", { name: "Simpan perubahan" });
    expect(saveButton).toBeDisabled();
    expect(
      screen.getByRole("alert")
    ).toHaveTextContent(
      "Gagal memuat masa berlaku voucher. Penyimpanan dinonaktifkan agar nilai tersimpan tidak tertimpa."
    );

    fireEvent.click(saveButton);
    expect(updateSiteSettingMock).not.toHaveBeenCalled();
  });
});

describe("SettingsClient payment and member rules", () => {
  const initialAppSettings = { pendingOrderExpiryHours: 48, memberMinAgeYears: 12 };
  const hours = () => screen.getByLabelText("Batas waktu pembayaran (jam)");
  const age = () => screen.getByLabelText("Usia minimum member (tahun)");
  const save = () => screen.getByRole("button", { name: "Simpan pengaturan" });

  beforeEach(() => {
    vi.clearAllMocks();
    updateAppSettingsMock.mockResolvedValue({ success: true, message: "Pengaturan berhasil disimpan." });
  });

  test("saves both values", async () => {
    renderSettings({ initialAppSettings });
    expect(hours()).toHaveValue(48);
    expect(age()).toHaveValue(12);

    fireEvent.change(hours(), { target: { value: "24" } });
    fireEvent.change(age(), { target: { value: "0" } });
    fireEvent.click(save());

    await waitFor(() => {
      expect(updateAppSettingsMock).toHaveBeenCalledWith({
        pendingOrderExpiryHours: 24,
        memberMinAgeYears: 0,
      });
    });
    expect(await screen.findByText("Pengaturan berhasil disimpan.")).toBeInTheDocument();
  });

  test.each(["", "0", "721", "1.5"])("blocks saving %j hours", (value) => {
    renderSettings({ initialAppSettings });
    fireEvent.change(hours(), { target: { value } });
    expect(save()).toBeDisabled();
    expect(hours()).toHaveAttribute("aria-invalid", "true");
  });

  test("shows an alert when the values could not be loaded", () => {
    renderSettings({ initialAppSettings: null });
    expect(screen.getByRole("alert")).toHaveTextContent("Gagal memuat pengaturan pembayaran dan member.");
    expect(screen.queryByRole("button", { name: "Simpan pengaturan" })).not.toBeInTheDocument();
  });
});
