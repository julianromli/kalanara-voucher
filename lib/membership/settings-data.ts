import "server-only";

import {
  DEFAULT_MEMBER_MIN_AGE,
  INVALID_BIRTH_DATE_MESSAGE,
  MAX_MEMBER_MIN_AGE,
  birthDateProblem,
  isBelowMinAge,
  minAgeMessage,
  type BirthDateProblem,
} from "@/lib/membership/birth-date";
import { DEFAULT_MEMBER_TIERS, type MemberTier } from "@/lib/membership/rules";
import { getAdminClient } from "@/lib/supabase/admin";

// Membership rules stored in the database. Both loaders fall back to the
// built-in defaults, so a failed read never blocks a member card.

/** Levels from member_tiers, lowest first. */
export async function loadMemberTiers(): Promise<MemberTier[]> {
  try {
    const { data, error } = await getAdminClient()
      .from("member_tiers")
      .select("tier, name, min_stamps, benefit_label")
      .order("tier", { ascending: true });
    if (!error && Array.isArray(data) && data.length > 0) {
      return data.map((row) => ({
        tier: row.tier,
        name: row.name,
        minStamps: row.min_stamps,
        benefitLabel: row.benefit_label,
      }));
    }
  } catch {
    // Fall through to the defaults.
  }
  return [...DEFAULT_MEMBER_TIERS];
}

export async function loadMemberMinAge(): Promise<number> {
  try {
    const { data, error } = await getAdminClient()
      .from("app_settings")
      .select("member_min_age_years")
      .maybeSingle();
    const years = data?.member_min_age_years;
    if (!error && typeof years === "number") return years;
  } catch {
    // The database still enforces the stored value on write.
  }
  return DEFAULT_MEMBER_MIN_AGE;
}

export interface BirthDateRejection {
  status: BirthDateProblem;
  minAge: number;
  message: string;
}

function tooYoung(minAge: number): BirthDateRejection {
  return { status: "member_too_young", minAge, message: minAgeMessage(minAge) };
}

/**
 * Checks the minimum age. Pass `memberId` for a profile edit: a stored birth
 * date that does not change is always accepted.
 */
export async function checkMemberAge(
  birthDate: string,
  memberId?: string,
): Promise<BirthDateRejection | null> {
  if (!isBelowMinAge(birthDate, MAX_MEMBER_MIN_AGE)) return null;
  const minAge = await loadMemberMinAge();
  if (!isBelowMinAge(birthDate, minAge)) return null;
  if (memberId) {
    const { data, error } = await getAdminClient()
      .from("members")
      .select("birth_date")
      .eq("id", memberId)
      .maybeSingle();
    // Unknown member or failed read: the write itself gives the answer.
    if (error || !data || data.birth_date === birthDate) return null;
  }
  return tooYoung(minAge);
}

/** Maps the database's birth date errors; null for any other error. */
export async function birthDateRejection(
  error: { code?: string; message?: string; details?: string | null } | null | undefined,
): Promise<BirthDateRejection | null> {
  const problem = birthDateProblem(error);
  if (!problem) return null;
  const reported = Number(/(\d+) years/.exec(error?.details ?? "")?.[1]);
  const minAge = Number.isInteger(reported) ? reported : await loadMemberMinAge();
  if (problem === "member_too_young") return tooYoung(minAge);
  return { status: problem, minAge, message: INVALID_BIRTH_DATE_MESSAGE };
}
