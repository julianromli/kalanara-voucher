import { jakartaDateISO } from "@/lib/membership/format";
import { isCalendarDay } from "@/lib/membership/stamp-log";

/** A real calendar day from 1900 up to today (Jakarta). */
export function isRealBirthDate(value: string): boolean {
  if (!isCalendarDay(value)) return false;
  const year = Number(value.slice(0, 4));
  return year >= 1900 && value <= jakartaDateISO();
}
