"use client";

import { useId, useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DateTimePicker, formatDateTimeLocal, parseDateTimeLocal } from "@/components/ui/date-time-picker"; // pragma: allowlist secret
import { Input } from "@/components/ui/input";
import { useToast } from "@/context/ToastContext";
import { savePromotion } from "@/lib/actions/promotions";
import {
  discountedPrice,
  discountPercent,
  fromJakartaInput,
  toJakartaInput,
} from "@/lib/catalog/promotions";
import type { AdminPromotion, PromotionService } from "@/lib/catalog/types";
import { CATALOG_LIMITS, validatePromotionInput } from "@/lib/catalog/validation";
import { formatCurrency } from "@/lib/constants";
import { cn } from "@/lib/utils";

interface PromotionFormProps {
  promotion: AdminPromotion | null;
  services: PromotionService[];
  onDone: () => void;
}

const labelClass = "mb-1.5 block text-sm font-medium text-foreground";
const DAY_MS = 24 * 60 * 60 * 1000;

/** Keep the stored instant, seconds included, when the field was not touched. */
function resolveInstant(value: string, stored?: string): string {
  if (stored && toJakartaInput(stored) === value) return new Date(stored).toISOString();
  return fromJakartaInput(value) ?? "";
}

export function PromotionForm({ promotion, services, onDone }: PromotionFormProps) {
  const id = useId();
  const { showToast } = useToast();
  const [name, setName] = useState(promotion?.name ?? "");
  const [startsAt, setStartsAt] = useState(() => toJakartaInput(promotion?.starts_at ?? Date.now()));
  const [endsAt, setEndsAt] = useState(() =>
    promotion ? toJakartaInput(promotion.ends_at) : `${toJakartaInput(Date.now() + 7 * DAY_MS).slice(0, 10)}T23:59`
  );
  const [isActive, setIsActive] = useState(promotion?.is_active ?? true);
  // Presence of a key means the service is selected.
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries((promotion?.prices ?? []).map((p) => [p.service_id, String(p.sale_price)]))
  );
  const [percent, setPercent] = useState("");
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, startSave] = useTransition();

  const available = services.filter(
    (s) => s.id in prices || (s.is_active && s.base_price > 1)
  );
  const needle = query.trim().toLowerCase();
  const visible = available.filter(
    (s) => !needle || `${s.name} ${s.category_name}`.toLowerCase().includes(needle)
  );
  const selected = available.filter((s) => s.id in prices);
  const allVisibleSelected = visible.length > 0 && visible.every((s) => s.id in prices);

  const setSelected = (targets: PromotionService[], checked: boolean) =>
    setPrices((current) => {
      const next = { ...current };
      for (const service of targets) {
        if (!checked) delete next[service.id];
        else if (!(service.id in next)) {
          const suggested = discountedPrice(service.base_price, Number(percent));
          next[service.id] = suggested ? String(suggested) : "";
        }
      }
      return next;
    });

  const applyPercent = () => {
    const value = Number(percent);
    if (!Number.isFinite(value) || value <= 0 || value >= 100) {
      setError("Isi persentase diskon antara 0 dan 100.");
      return;
    }
    if (selected.length === 0) {
      setError("Pilih layanan terlebih dahulu.");
      return;
    }
    setError(null);
    setPrices(
      Object.fromEntries(
        selected.map((s) => [s.id, String(discountedPrice(s.base_price, value) ?? prices[s.id])])
      )
    );
  };

  const save = () => {
    const parsed = validatePromotionInput({
      name,
      starts_at: resolveInstant(startsAt, promotion?.starts_at),
      ends_at: resolveInstant(endsAt, promotion?.ends_at),
      is_active: isActive,
      prices: selected.map((s) => ({ service_id: s.id, sale_price: Number(prices[s.id]) })),
    });
    const tooHigh = selected.find((s) => Number(prices[s.id]) >= s.base_price);
    if (tooHigh) {
      setError(`Harga promo ${tooHigh.name} harus lebih rendah dari harga jual normal.`);
      return;
    }
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setError(null);

    startSave(async () => {
      try {
        const result = await savePromotion(promotion?.id ?? null, parsed.data);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        showToast(promotion ? "Promosi berhasil diperbarui." : "Promosi berhasil dibuat.", "success");
        onDone();
      } catch {
        setError("Gagal menyimpan promosi. Coba lagi.");
      }
    });
  };

  return (
    <div className="min-w-0 space-y-5">
      <div>
        <label htmlFor={`${id}-name`} className={labelClass}>
          Nama promosi
        </label>
        <Input
          id={`${id}-name`}
          value={name}
          maxLength={CATALOG_LIMITS.shortName}
          placeholder="Misal: Flash Sale 2.2"
          onChange={(event) => setName(event.target.value)}
          className="min-h-11"
        />
        <p className="mt-1 text-xs text-muted-foreground">Nama ini tampil sebagai label di katalog.</p>
      </div>

      <div className="grid gap-4">
        <div>
          <label htmlFor={`${id}-start`} className={labelClass}>
            Mulai (WIB)
          </label>
          <DateTimePicker
            id={`${id}-start`}
            aria-label="Mulai (WIB)"
            required
            value={parseDateTimeLocal(startsAt)} // pragma: allowlist secret
            onChange={(date) => setStartsAt(date ? formatDateTimeLocal(date) : "")} // pragma: allowlist secret
            placeholder="Pilih tanggal mulai"
          />
        </div>
        <div>
          <label htmlFor={`${id}-end`} className={labelClass}>
            Selesai (WIB)
          </label>
          <DateTimePicker
            id={`${id}-end`}
            aria-label="Selesai (WIB)"
            required
            value={parseDateTimeLocal(endsAt)} // pragma: allowlist secret
            onChange={(date) => setEndsAt(date ? formatDateTimeLocal(date) : "")} // pragma: allowlist secret
            placeholder="Pilih tanggal selesai"
          />
        </div>
      </div>

      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-muted/30 px-4 py-3">
        <Checkbox
          checked={isActive}
          onCheckedChange={(checked) => setIsActive(checked === true)}
          className="mt-0.5"
        />
        <span>
          <span className="block text-sm font-medium text-foreground">Promosi aktif</span>
          <span className="block text-sm text-muted-foreground">
            Harga promo berlaku otomatis selama periode ini. Matikan untuk menyimpan tanpa menayangkan.
          </span>
        </span>
      </label>

      <fieldset className="min-w-0 space-y-3">
        <legend className={labelClass}>Harga promo per layanan</legend>

        <div className="flex flex-col gap-2 rounded-xl border border-border bg-muted/30 p-3 sm:flex-row sm:items-end">
          <div className="sm:w-40">
            <label htmlFor={`${id}-percent`} className="mb-1 block text-xs font-medium text-muted-foreground">
              Diskon (%)
            </label>
            <Input
              id={`${id}-percent`}
              type="number"
              min={1}
              max={99}
              step="any"
              value={percent}
              placeholder="10"
              onChange={(event) => setPercent(event.target.value)}
              className="min-h-10 bg-background"
            />
          </div>
          <Button type="button" variant="outline" className="min-h-10" onClick={applyPercent}>
            Terapkan ke {selected.length} layanan
          </Button>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            aria-label="Cari layanan"
            placeholder="Cari layanan atau kategori..."
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="min-h-10 sm:flex-1"
          />
          <Button
            type="button"
            variant="ghost"
            className="min-h-10"
            disabled={visible.length === 0}
            onClick={() => setSelected(visible, !allVisibleSelected)}
          >
            {allVisibleSelected ? "Batalkan pilihan" : "Pilih semua"}
          </Button>
        </div>

        <ul className="max-h-96 divide-y divide-border overflow-y-auto rounded-xl border border-border">
          {visible.length === 0 ? (
            <li className="px-4 py-6 text-center text-sm text-muted-foreground">Tidak ada layanan.</li>
          ) : (
            visible.map((service) => {
              const checked = service.id in prices;
              const value = prices[service.id] ?? "";
              const sale = Number(value);
              const valid = Number.isInteger(sale) && sale > 0 && sale < service.base_price;
              return (
                <li
                  key={service.id}
                  className={cn("flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center", checked && "bg-primary/5")}
                >
                  <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                    <Checkbox
                      checked={checked}
                      onCheckedChange={(next) => setSelected([service], next === true)}
                      className="mt-0.5"
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-foreground break-words">
                        {service.name}
                        {service.is_active ? "" : " (Nonaktif)"}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {service.kind === "bundle" ? "Bundle" : `${service.duration} menit`} ·{" "}
                        <span className="tabular-nums">{formatCurrency(service.base_price)}</span>
                      </span>
                    </span>
                  </label>
                  {checked ? (
                    <div className="flex items-center gap-2 pl-7 sm:pl-0">
                      <Input
                        type="number"
                        min={1}
                        max={service.base_price - 1}
                        step={1000}
                        aria-label={`Harga promo ${service.name}`}
                        aria-invalid={value !== "" && !valid}
                        placeholder="Harga promo"
                        value={value}
                        onChange={(event) =>
                          setPrices((current) => ({ ...current, [service.id]: event.target.value }))
                        }
                        className="min-h-10 bg-background sm:w-36"
                      />
                      <span className="w-12 shrink-0 text-right text-sm tabular-nums text-primary">
                        {valid ? `-${discountPercent(service.base_price, sale)}%` : ""}
                      </span>
                    </div>
                  ) : null}
                </li>
              );
            })
          )}
        </ul>
      </fieldset>

      {error ? (
        <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <div className="flex flex-col-reverse gap-3 border-t border-border pt-4 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" className="min-h-11" onClick={onDone} disabled={isSaving}>
          Batal
        </Button>
        <Button type="button" className="min-h-11" onClick={save} disabled={isSaving}>
          {isSaving ? <Loader2 className="size-4 animate-spin" /> : null}
          {promotion ? "Simpan Perubahan" : "Buat Promosi"}
        </Button>
      </div>
    </div>
  );
}
