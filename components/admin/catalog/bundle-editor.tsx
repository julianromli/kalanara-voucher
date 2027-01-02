"use client";

import { useId } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { totalSessions } from "@/lib/catalog/pricing";
import type { BundleComponentInput, CatalogService } from "@/lib/catalog/types";
import { CATALOG_LIMITS } from "@/lib/catalog/validation";
import { cn } from "@/lib/utils";

const FREE_CHOICE = "free";

export interface BundleRowDraft {
  key: string;
  /** A service id, FREE_CHOICE, or "" before a choice. */
  target: string;
  label: string;
  quantity: string;
  duration: string;
  unitValue: string;
}

let nextKey = 0;

export function newBundleRow(quantity = 1): BundleRowDraft {
  nextKey += 1;
  return { key: `row-${nextKey}`, target: "", label: "", quantity: String(quantity), duration: "", unitValue: "" };
}

export function toBundleDrafts(components: readonly BundleComponentInput[]): BundleRowDraft[] {
  return components.map((c) => ({
    ...newBundleRow(c.quantity),
    target: c.component_id ?? FREE_CHOICE,
    label: c.label ?? "",
    duration: c.duration ? String(c.duration) : "",
    unitValue: c.unit_value ? String(c.unit_value) : "",
  }));
}

export function fromBundleDrafts(rows: BundleRowDraft[]): BundleComponentInput[] {
  return rows.map((row) => {
    const free = row.target === FREE_CHOICE;
    return {
      component_id: free || !row.target ? null : row.target,
      label: free ? row.label.trim() || null : null,
      quantity: Number(row.quantity),
      duration: row.duration.trim() ? Number(row.duration) : null,
      unit_value: row.unitValue.trim() ? Number(row.unitValue) : null,
    };
  });
}

interface BundleEditorProps {
  isBundle: boolean;
  rows: BundleRowDraft[];
  treatments: CatalogService[];
  /** Names of bundles that contain this service. */
  usedIn: string[];
  onChange: (next: { isBundle: boolean; rows: BundleRowDraft[] }) => void;
  disabled?: boolean;
}

const fieldLabel = "mb-1 block text-xs font-medium text-muted-foreground";

export function BundleEditor({ isBundle, rows, treatments, usedIn, onChange, disabled }: BundleEditorProps) {
  const id = useId();
  const total = totalSessions(rows.map((row) => ({ quantity: Number(row.quantity) || 0 })));
  const totalValid = total >= CATALOG_LIMITS.bundleMin && total <= CATALOG_LIMITS.bundleMax;
  const locked = usedIn.length > 0 && !isBundle;

  const update = (key: string, patch: Partial<BundleRowDraft>) =>
    onChange({ isBundle, rows: rows.map((row) => (row.key === key ? { ...row, ...patch } : row)) });

  return (
    <fieldset className="space-y-3" disabled={disabled}>
      <legend className="mb-1.5 text-sm font-medium text-foreground">Jenis layanan</legend>
      <div className="grid grid-cols-2 gap-2">
        {[
          { bundle: false, label: "Layanan tunggal" },
          { bundle: true, label: "Paket bundle" },
        ].map((option) => (
          <button
            key={option.label}
            type="button"
            aria-pressed={isBundle === option.bundle}
            disabled={option.bundle && locked}
            onClick={() =>
              onChange({
                isBundle: option.bundle,
                rows: option.bundle && rows.length === 0 ? [newBundleRow(2)] : rows,
              })
            }
            className={cn(
              "min-h-11 rounded-lg border px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
              isBundle === option.bundle
                ? "border-primary bg-primary/10 text-primary"
                : "border-border text-muted-foreground hover:text-foreground"
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      {locked ? (
        <p className="text-sm text-muted-foreground">
          Dipakai di dalam bundle: {usedIn.join(", ")}. Layanan ini harus tetap tunggal.
        </p>
      ) : null}

      {isBundle ? (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Pembeli mendapat satu kode voucher. Setiap sesi ditukar satu per satu.
          </p>
          {rows.map((row, index) => {
            const rowId = `${id}-${row.key}`;
            const treatment = treatments.find((t) => t.id === row.target);
            const options = treatments.filter((t) => t.is_active || t.id === row.target);
            return (
              <div
                key={row.key}
                role="group"
                aria-label={`Isi bundle ${index + 1}`}
                className="space-y-3 rounded-lg border border-border p-3"
              >
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <label htmlFor={`${rowId}-target`} className={fieldLabel}>
                      Perawatan
                    </label>
                    <Select value={row.target} onValueChange={(target) => update(row.key, { target })}>
                      <SelectTrigger id={`${rowId}-target`} className="min-h-11 w-full">
                        <SelectValue placeholder="Pilih perawatan" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={FREE_CHOICE}>Pilihan bebas (tulis sendiri)</SelectItem>
                        {options.map((t) => (
                          <SelectItem key={t.id} value={t.id}>
                            {t.name} ({t.duration} menit){t.is_active ? "" : " (Nonaktif)"}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    className="size-11 shrink-0 p-0 hover:bg-destructive/10 hover:text-destructive"
                    aria-label={`Hapus isi bundle ${index + 1}`}
                    onClick={() => onChange({ isBundle, rows: rows.filter((r) => r.key !== row.key) })}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>

                {row.target === FREE_CHOICE ? (
                  <div>
                    <label htmlFor={`${rowId}-label`} className={fieldLabel}>
                      Nama pilihan bebas
                    </label>
                    <Input
                      id={`${rowId}-label`}
                      value={row.label}
                      maxLength={CATALOG_LIMITS.shortName}
                      placeholder="Misal: Bebas Pilih"
                      onChange={(event) => update(row.key, { label: event.target.value })}
                      className="min-h-11"
                    />
                  </div>
                ) : null}

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div>
                    <label htmlFor={`${rowId}-qty`} className={fieldLabel}>
                      Jumlah
                    </label>
                    <Input
                      id={`${rowId}-qty`}
                      type="number"
                      min={1}
                      max={CATALOG_LIMITS.bundleMax}
                      value={row.quantity}
                      onChange={(event) => update(row.key, { quantity: event.target.value })}
                      className="min-h-11"
                    />
                  </div>
                  <div>
                    <label htmlFor={`${rowId}-duration`} className={fieldLabel}>
                      Durasi (opsional)
                    </label>
                    <Input
                      id={`${rowId}-duration`}
                      type="number"
                      min={1}
                      max={CATALOG_LIMITS.duration}
                      value={row.duration}
                      placeholder={treatment ? String(treatment.duration) : "Menit"}
                      onChange={(event) => update(row.key, { duration: event.target.value })}
                      className="min-h-11"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <label htmlFor={`${rowId}-value`} className={fieldLabel}>
                      Nilai per sesi (opsional)
                    </label>
                    <Input
                      id={`${rowId}-value`}
                      type="number"
                      min={1}
                      step={1000}
                      value={row.unitValue}
                      placeholder={treatment ? String(treatment.base_price) : "IDR"}
                      onChange={(event) => update(row.key, { unitValue: event.target.value })}
                      className="min-h-11"
                    />
                  </div>
                </div>
              </div>
            );
          })}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={total >= CATALOG_LIMITS.bundleMax}
              onClick={() => onChange({ isBundle, rows: [...rows, newBundleRow()] })}
            >
              <Plus className="size-4" />
              Tambah isi
            </Button>
            <p aria-live="polite" className={cn("text-sm tabular-nums", totalValid ? "text-muted-foreground" : "text-destructive")}>
              Total {total} sesi ({CATALOG_LIMITS.bundleMin}-{CATALOG_LIMITS.bundleMax})
            </p>
          </div>
          <p className="text-xs text-muted-foreground">
            Nilai per sesi dipakai untuk membagi harga bundle ke setiap sesi. Kosongkan untuk memakai harga perawatan.
          </p>
        </div>
      ) : null}
    </fieldset>
  );
}
