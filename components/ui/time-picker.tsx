"use client";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type TimePickerProps = {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  disabled?: boolean;
  name?: string;
  required?: boolean;
  min?: string;
  max?: string;
  className?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean | "true" | "false";
};

/** Accepts `HH:mm` or `HH:mm:ss` and returns `HH:mm`. */
export function parseTime(value: string): string {
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!match) return "";
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = match[3] === undefined ? 0 : Number(match[3]);
  if (hour > 23 || minute > 59 || second > 59) return "";
  return `${match[1]}:${match[2]}`;
}

/**
 * A native `<input type="time">` (24-hour where the platform allows, minute
 * steps). Browsers give it a keyboard-friendly editor and a wheel picker on
 * phones, and enforce min/max/required on submit.
 */
export function TimePicker({
  value,
  onChange,
  id,
  disabled = false,
  name,
  required = false,
  min,
  max,
  className,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
}: TimePickerProps) {
  return (
    <Input
      type="time"
      step={60}
      id={id}
      name={name}
      value={parseTime(value)}
      onChange={(event) => onChange(parseTime(event.target.value))}
      min={min ? parseTime(min) || undefined : undefined}
      max={max ? parseTime(max) || undefined : undefined}
      required={required}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-describedby={ariaDescribedBy}
      aria-invalid={ariaInvalid}
      className={cn("h-11 min-h-11 rounded-md text-base tabular-nums md:text-base", className)}
    />
  );
}
