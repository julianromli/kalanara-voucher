"use client";

import { useState, useTransition } from "react";
import { Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/context/ToastContext";
import { updateAppSettings } from "@/lib/actions/app-settings";
import {
  APP_SETTING_LIMITS,
  isValidAppSetting,
  type AppSettings,
} from "@/lib/admin/app-settings";

interface AppSettingsCardProps {
  /** Null when the stored values could not be loaded. */
  initialSettings: AppSettings | null;
}

const FIELDS: { key: keyof AppSettings; id: string; label: string; help: string }[] = [
  {
    key: "pendingOrderExpiryHours",
    id: "pending-order-expiry-hours",
    label: "Batas waktu pembayaran (jam)",
    help: "Pesanan yang belum dibayar kedaluwarsa setelah waktu ini. Berlaku juga untuk pesanan yang sedang menunggu.",
  },
  {
    key: "memberMinAgeYears",
    id: "member-min-age-years",
    label: "Usia minimum member (tahun)",
    help: "Berlaku untuk pendaftaran baru dan perubahan tanggal lahir. Isi 0 jika tanpa batas usia.",
  },
];

export function AppSettingsCard({ initialSettings }: AppSettingsCardProps) {
  const { showToast } = useToast();
  const [values, setValues] = useState<Record<keyof AppSettings, string>>({
    pendingOrderExpiryHours: String(initialSettings?.pendingOrderExpiryHours ?? ""),
    memberMinAgeYears: String(initialSettings?.memberMinAgeYears ?? ""),
  });
  const [isSaving, startSaveTransition] = useTransition();

  const parse = (key: keyof AppSettings) => (values[key].trim() === "" ? Number.NaN : Number(values[key]));
  const isValid = FIELDS.every(({ key }) => isValidAppSetting(key, parse(key)));

  const handleSave = () => {
    if (!initialSettings || !isValid) return;
    startSaveTransition(async () => {
      try {
        const result = await updateAppSettings({
          pendingOrderExpiryHours: parse("pendingOrderExpiryHours"),
          memberMinAgeYears: parse("memberMinAgeYears"),
        });
        showToast(result.message, result.success ? "success" : "error");
      } catch {
        showToast("Gagal menyimpan pengaturan.", "error");
      }
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Settings2 className="size-5" aria-hidden />
          Pembayaran dan member
        </CardTitle>
        <CardDescription>Aturan yang diterapkan otomatis oleh sistem.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {initialSettings ? (
          <>
            {FIELDS.map(({ key, id, label, help }) => {
              const { min, max } = APP_SETTING_LIMITS[key];
              const invalid = !isValidAppSetting(key, parse(key));
              return (
                <div key={key}>
                  <Label htmlFor={id}>{label}</Label>
                  <Input
                    id={id}
                    type="number"
                    inputMode="numeric"
                    min={min}
                    max={max}
                    step={1}
                    aria-describedby={`${id}-help`}
                    aria-invalid={invalid}
                    className="mt-1.5 max-w-40"
                    value={values[key]}
                    onChange={(event) =>
                      setValues((current) => ({ ...current, [key]: event.target.value }))
                    }
                    disabled={isSaving}
                  />
                  <p
                    id={`${id}-help`}
                    className={`mt-2 text-sm ${invalid ? "text-destructive" : "text-muted-foreground"}`}
                  >
                    {help} Gunakan bilangan bulat dari {min} sampai {max}.
                  </p>
                </div>
              );
            })}
            <Button onClick={handleSave} disabled={isSaving || !isValid}>
              {isSaving ? "Menyimpan..." : "Simpan pengaturan"}
            </Button>
          </>
        ) : (
          <p className="text-sm text-destructive" role="alert">
            Gagal memuat pengaturan pembayaran dan member. Muat ulang halaman untuk mencoba lagi.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
