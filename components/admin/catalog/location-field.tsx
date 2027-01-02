"use client";

import { useId, useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { createServiceLocation } from "@/lib/actions/services";
import type { ServiceLocation } from "@/lib/catalog/types";
import { CATALOG_LIMITS } from "@/lib/catalog/validation";

const NO_LOCATION = "none";

interface LocationFieldProps {
  value: string;
  locations: ServiceLocation[];
  onChange: (locationId: string) => void;
  onCreated: (location: ServiceLocation) => void;
  disabled?: boolean;
}

export function LocationField({ value, locations, onChange, onCreated, disabled }: LocationFieldProps) {
  const id = useId();
  const [isAdding, setIsAdding] = useState(false);
  const [name, setName] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setIsAdding(false);
    setName("");
    setError(null);
  };

  const add = async () => {
    if (!name.trim() || isSaving) return;
    setIsSaving(true);
    setError(null);
    try {
      const result = await createServiceLocation(name);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onCreated(result.data);
      onChange(result.data.id);
      close();
    } catch {
      setError("Gagal menambahkan lokasi.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-foreground">
        Lokasi
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Select
          value={value || NO_LOCATION}
          onValueChange={(next) => onChange(next === NO_LOCATION ? "" : next)}
          disabled={disabled}
        >
          <SelectTrigger id={id} className="min-h-11 w-full sm:flex-1">
            <SelectValue placeholder="Tanpa lokasi" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_LOCATION}>Tanpa lokasi</SelectItem>
            {locations.map((location) => (
              <SelectItem key={location.id} value={location.id}>
                {location.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {isAdding ? null : (
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={disabled}
            onClick={() => setIsAdding(true)}
          >
            <Plus className="size-4" />
            Lokasi baru
          </Button>
        )}
      </div>

      {isAdding ? (
        <div className="mt-2 space-y-2 rounded-lg border border-border bg-muted/30 p-3">
          <label htmlFor={`${id}-new`} className="block text-sm font-medium text-foreground">
            Nama lokasi baru
          </label>
          <Input
            id={`${id}-new`}
            value={name}
            maxLength={CATALOG_LIMITS.shortName}
            autoFocus
            placeholder="Misal: Lantai 2"
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void add();
              }
            }}
            className="min-h-11"
          />
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={close} disabled={isSaving}>
              Urungkan
            </Button>
            <Button type="button" size="sm" onClick={() => void add()} disabled={isSaving || !name.trim()}>
              {isSaving ? <Loader2 className="size-4 animate-spin" /> : null}
              Tambah lokasi
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
