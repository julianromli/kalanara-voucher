import { jakartaDateISO } from "@/lib/membership/format";
import { addMonths } from "@/lib/membership/rules";
import { isCalendarDay } from "@/lib/membership/stamp-log";

/** A real calendar day from 1900 up to today (Jakarta). */
export function isRealBirthDate(value: string): boolean {
  if (!isCalendarDay(value)) return false;
  const year = Number(value.slice(0, 4));
  return year >= 1900 && value <= jakartaDateISO();
}

export const DEFAULT_MEMBER_MIN_AGE = 12;
/** Highest value app_settings.member_min_age_years accepts (migration 046). */
export const MAX_MEMBER_MIN_AGE = 21;

/** True when someone born on `birthDate` is younger than `minAge` today. */
export function isBelowMinAge(
  birthDate: string,
  minAge: number,
  today: string = jakartaDateISO(),
): boolean {
  // Same rule as the database: birth date + N years, 29 Feb becomes 28 Feb.
  return addMonths(birthDate, minAge * 12) > today;
}

export function minAgeMessage(minAge: number): string {
  return `Usia member minimal ${minAge} tahun. Cek lagi tanggal lahirnya.`;
}

export const INVALID_BIRTH_DATE_MESSAGE = "Tanggal lahir tidak valid. Cek lagi tanggalnya.";

export type BirthDateProblem = "member_too_young" | "invalid_birth_date";

/** The birth date rule a database error reports (migration 050). */
export function birthDateProblem(
  error: { code?: string; message?: string } | null | undefined,
): BirthDateProblem | null {
  if (error?.code !== "23514") return null;
  return error.message === "member_too_young" || error.message === "invalid_birth_date"
    ? error.message
    : null;
}
