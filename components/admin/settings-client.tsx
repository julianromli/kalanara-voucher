"use client";

import { useState, useTransition } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { TicketIcon } from "@hugeicons/core-free-icons";
import { DashboardHeader } from "@/components/admin/dashboard-header";
import { AdminPageBody, AdminPageIntro } from "@/components/admin/admin-page";
import { AppSettingsCard } from "@/components/admin/app-settings-card";
import type { AppSettings } from "@/lib/admin/app-settings";
import { useToast } from "@/context/ToastContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { updateSiteSetting } from "@/lib/actions/crm";
import {
  VOUCHER_DEFAULT_EXPIRATION_DAYS_KEY,
  VOUCHER_EXPIRATION_DAYS_MAX,
  VOUCHER_EXPIRATION_DAYS_MIN,
  normalizeVoucherExpirationDaysInput,
} from "@/lib/payment/voucher-expiry";

interface SettingsClientProps {
  initialVoucherExpiration: number;
  voucherExpirationLoadError?: boolean;
  /** Null when loading failed. Left out, the card is not shown. */
  initialAppSettings?: AppSettings | null;
}

const LOAD_ERROR_MESSAGE =
  "Gagal memuat masa berlaku voucher. Penyimpanan dinonaktifkan agar nilai tersimpan tidak tertimpa.";

export function SettingsClient({
  initialVoucherExpiration,
  voucherExpirationLoadError = false,
  initialAppSettings,
}: SettingsClientProps) {
  const { showToast } = useToast();
  // Seeded once; updateSiteSetting revalidates /admin/settings on save.
  const [voucherExpiration, setVoucherExpiration] = useState(
    initialVoucherExpiration,
  );
  const [isSaving, startSaveTransition] = useTransition();

  const handleSave = () => {
    if (voucherExpirationLoadError) {
      showToast(LOAD_ERROR_MESSAGE, "error");
      return;
    }

    startSaveTransition(async () => {
      try {
        const days = normalizeVoucherExpirationDaysInput(voucherExpiration);
        await updateSiteSetting(VOUCHER_DEFAULT_EXPIRATION_DAYS_KEY, String(days));
        setVoucherExpiration(days);
        showToast("Masa berlaku voucher berhasil disimpan.", "success");
      } catch {
        showToast("Gagal menyimpan masa berlaku voucher.", "error");
      }
    });
  };

  return (
    <>
      <DashboardHeader title="Pengaturan" showActions={false} />
      <AdminPageBody>
        <div className="mx-auto w-full max-w-4xl space-y-6">
          <AdminPageIntro description="Atur nilai bawaan untuk voucher, pembayaran, dan member." />

          {voucherExpirationLoadError ? (
            <p className="text-sm text-destructive" role="alert">
              {LOAD_ERROR_MESSAGE}
            </p>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <HugeiconsIcon icon={TicketIcon} className="size-5" />
                Masa berlaku voucher
              </CardTitle>
              <CardDescription>
                Berlaku untuk voucher yang dibuat setelah perubahan disimpan.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label htmlFor="expiration-days">Masa berlaku bawaan (hari)</Label>
                <Input
                  id="expiration-days"
                  type="number"
                  inputMode="numeric"
                  min={VOUCHER_EXPIRATION_DAYS_MIN}
                  max={VOUCHER_EXPIRATION_DAYS_MAX}
                  aria-describedby="expiration-days-help"
                  className="mt-1.5 max-w-40"
                  value={Number.isFinite(voucherExpiration) ? voucherExpiration : ""}
                  onChange={(event) =>
                    setVoucherExpiration(
                      event.target.value === ""
                        ? Number.NaN
                        : Number(event.target.value),
                    )
                  }
                  disabled={isSaving}
                />
                <p
                  id="expiration-days-help"
                  className="mt-2 text-sm text-muted-foreground"
                >
                  Voucher baru kedaluwarsa setelah jumlah hari ini dari
                  pembayaran. Gunakan bilangan bulat dari{" "}
                  {VOUCHER_EXPIRATION_DAYS_MIN} sampai{" "}
                  {VOUCHER_EXPIRATION_DAYS_MAX}.
                </p>
              </div>
              <Button
                onClick={handleSave}
                disabled={isSaving || voucherExpirationLoadError}
              >
                {isSaving ? "Menyimpan..." : "Simpan perubahan"}
              </Button>
            </CardContent>
          </Card>

          {initialAppSettings !== undefined ? (
            <AppSettingsCard initialSettings={initialAppSettings} />
          ) : null}
        </div>
      </AdminPageBody>
    </>
  );
}
