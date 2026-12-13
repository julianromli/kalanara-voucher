"use client";

import * as React from "react";
import { CalendarIcon, XIcon } from "lucide-react";
import { id as dayPickerId } from "react-day-picker/locale";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatLocalISODate } from "@/lib/local-date";
import { cn } from "@/lib/utils";
// Motion: enter/exit animate via the shared ui/popover (data-[state] animate-in/out), so nothing extra is needed here.

const DEFAULT_MIN_YEAR = 1900;
const DEFAULT_FUTURE_YEARS = 10;

export type DatePickerProps = {
  value: Date | undefined;
  onChange: (date: Date | undefined) => void;
  min?: Date;
  max?: Date;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  name?: string;
  required?: boolean;
  clearable?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean | "true" | "false";
  "aria-required"?: boolean | "true" | "false";
};

const DATE_LABEL = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "long",
  year: "numeric",
});
const MONTH_LABEL = new Intl.DateTimeFormat("id-ID", { month: "long" });

/** "12 Maret 1994". */
export function formatDateLabel(date: Date): string {
  return DATE_LABEL.format(date);
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function DatePicker({
  value,
  onChange,
  min,
  max,
  placeholder = "Pilih tanggal",
  disabled = false,
  id,
  name,
  required = false,
  clearable,
  className,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  "aria-required": ariaRequired,
}: DatePickerProps) {
  const canClear = clearable ?? !required;
  const [open, setOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement>(null);

  if (disabled && open) setOpen(false);

  const startMonth = min ? startOfMonth(min) : new Date(DEFAULT_MIN_YEAR, 0, 1);
  const endMonth = max
    ? startOfMonth(max)
    : new Date(
        Math.max(new Date().getFullYear() + DEFAULT_FUTURE_YEARS, value?.getFullYear() ?? 0),
        11,
        1,
      );
  // The calendar mounts each time the popover opens, so it starts on the value.
  const defaultMonth = value ?? (max && new Date() > max ? max : min && new Date() < min ? min : new Date());

  const disabledDays: Array<{ before: Date } | { after: Date }> = [];
  if (min) disabledDays.push({ before: startOfDay(min) });
  if (max) disabledDays.push({ after: startOfDay(max) });

  return (
    <div className={cn("relative", className)}>
      <CalendarIcon
        className="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (disabled) return;
          setOpen(next);
        }}
        modal
      >
        <PopoverTrigger asChild>
          <Button
            ref={triggerRef}
            type="button"
            id={id}
            variant="outline"
            disabled={disabled}
            aria-label={ariaLabel}
            aria-labelledby={ariaLabelledBy}
            aria-describedby={ariaDescribedBy}
            aria-invalid={ariaInvalid}
            aria-required={ariaRequired ?? required}
            aria-haspopup="dialog"
            className={cn(
              "relative h-11 min-h-11 w-full justify-start rounded-md px-3 text-left text-base font-normal",
              "border-input bg-background hover:bg-background dark:bg-input/30 dark:hover:bg-input/30",
              "focus-visible:border-ring focus-visible:ring-ring/50",
              !value && "text-muted-foreground",
              canClear && value ? "pr-20" : "pr-3",
              "pl-10",
            )}
          >
            <span className="min-w-0 flex-1 truncate">
              {value ? formatDateLabel(value) : placeholder}
            </span>
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" sideOffset={4} className="z-[60] w-auto p-0">
          <Calendar
            mode="single"
            locale={dayPickerId}
            captionLayout="dropdown"
            defaultMonth={defaultMonth}
            startMonth={startMonth}
            endMonth={endMonth}
            selected={value}
            onSelect={(date) => {
              if (!date) {
                if (canClear) onChange(undefined);
                return;
              }
              onChange(startOfDay(date));
              setOpen(false);
            }}
            disabled={disabledDays}
            formatters={{ formatMonthDropdown: (month) => MONTH_LABEL.format(month) }}
            labels={{
              labelMonthDropdown: () => "Bulan",
              labelYearDropdown: () => "Tahun",
              labelPrevious: () => "Bulan sebelumnya",
              labelNext: () => "Bulan berikutnya",
            }}
            className="[--cell-size:2.75rem] p-3"
          />
        </PopoverContent>
      </Popover>
      {canClear && value && !disabled ? (
        <Button
          type="button"
          variant="ghost"
          className="absolute top-0 right-0 h-11 w-11 text-muted-foreground hover:text-foreground"
          aria-label="Hapus tanggal"
          onClick={() => {
            onChange(undefined);
            triggerRef.current?.focus();
          }}
        >
          <XIcon className="size-4" aria-hidden="true" />
        </Button>
      ) : null}
      <input
        type="text"
        tabIndex={-1}
        aria-hidden="true"
        name={name}
        value={value ? formatLocalISODate(value) : ""}
        required={required}
        disabled={disabled}
        className="sr-only"
        onChange={() => {}}
        onFocus={() => triggerRef.current?.focus()}
        onInvalid={(event) => {
          event.preventDefault();
          triggerRef.current?.focus();
        }}
      />
    </div>
  );
}
