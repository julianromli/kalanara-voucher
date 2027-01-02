"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { isRealBirthDate } from "@/lib/membership/birth-date";
import { normalizeMemberPhone } from "@/lib/membership/phone";
import {
  birthDateRejection,
  checkMemberAge,
  loadMemberTiers,
  type BirthDateRejection,
} from "@/lib/membership/settings-data";
import { parseMemberScan } from "@/lib/membership/scan";
import { signupIpLimiter, signupPhoneLimiter } from "@/lib/membership/signup-limit";
import { parseMemberSummary, type MemberSummary } from "@/lib/membership/summary";
import {
  DEFAULT_FOLLOWUP_TEMPLATES,
  FOLLOWUP_TEMPLATE_KEYS,
  fillFollowupTemplate,
  whatsAppLink,
  type FollowupTemplateStage,
} from "@/lib/membership/templates";
import { memberCardUrl, signupPageUrl, tokenTail, tryAppBaseUrl } from "@/lib/membership/urls";
import type { MemberListRow } from "@/lib/membership/list";
import { nextUnclaimedMilestone } from "@/lib/membership/copy";
import { firstName, jakartaDateISO } from "@/lib/membership/format";
import {
  STAMP_REASON_MAX,
  parseKeptClaims,
  parseStampHistory,
} from "@/lib/membership/stamp-corrections";
import { getClientIp } from "@/lib/rate-limit";
import { AdminPermission } from "@/lib/auth/admin-rbac";
import {
  logAdminAudit,
  requireAdminPermission,
} from "@/lib/auth/admin-rbac-server";
import { getAdminClient } from "@/lib/supabase/admin";
import {
  loadMemberFollowUp,
  loadMemberListPage,
  loadStampLogRows,
} from "@/lib/membership/admin-data";
import {
  filterStampLog,
  isCalendarDay,
  normalizeStampLogFilter,
  paginateStampLog,
  type StampLogRow,
} from "@/lib/membership/stamp-log";
import type { AdminPage } from "@/lib/actions/admin-pagination";

const milestones = [5, 10, 15, 20, 25, 30] as const;
const followupStages = ["day30", "day60", "day90", "day120", "birthday"] as const;

const nameSchema = z.string().trim().min(1).max(40);
const serviceNameSchema = z.string().trim().min(1).max(80);
const birthDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export type MemberActionError = { status: "error" };

// Postgres accepts any 8-4-4-4-12 hex id. z.string().uuid() also checks the RFC
// version and variant bits, which the hand-seeded services (Deep Sleep, Me Time
// and 6 others) fail, so their stamps were rejected before reaching the database.
const idSchema = z.guid();

export type MemberBirthDateError = { status: BirthDateRejection["status"]; message: string };

function birthDateError({ status, message }: BirthDateRejection): MemberBirthDateError {
  return { status, message };
}

/**
 * The service for a claim or a birthday discount. Callers send serviceId;
 * a page opened before that change may still send only serviceName.
 */
function chosenService(input: { serviceId?: string; serviceName?: string }) {
  if (input.serviceId != null) {
    return idSchema.safeParse(input.serviceId).success
      ? { p_service_id: input.serviceId, p_service_name: null }
      : null;
  }
  const name = serviceNameSchema.safeParse(input.serviceName);
  return name.success ? { p_service_id: null, p_service_name: name.data } : null;
}

function failure(): MemberActionError {
  return { status: "error" };
}

async function clientIp(): Promise<string> {
  const headerList = await headers();
  return getClientIp(new Request("https://voucher.kalanaraspa.com", { headers: headerList }));
}

export async function findMember(input: { scan: string; origin?: string }) {
  const access = await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
  const parsed = parseMemberScan(input.scan, {
    appUrl: tryAppBaseUrl() || undefined,
    origin: input.origin,
  });

  if (parsed.kind === "empty") return { status: "empty" as const };
  if (parsed.kind === "rejected") return { status: "rejected" as const };

  const supabase = getAdminClient();
  let memberId: string | null = null;

  if (parsed.kind === "token") {
    const { data, error } = await supabase
      .from("members")
      .select("id")
      .eq("card_token", parsed.token)
      .maybeSingle();
    if (error) return failure();
    memberId = data?.id ?? null;
  } else if (parsed.kind === "phone") {
    const { data, error } = await supabase
      .from("members")
      .select("id")
      .eq("phone", parsed.phone)
      .maybeSingle();
    if (error) return failure();
    memberId = data?.id ?? null;
  } else {
    const { data, error } = await supabase
      .from("members")
      .select("id")
      .eq("member_code", parsed.code)
      .maybeSingle();
    if (error) return failure();
    memberId = data?.id ?? null;
  }

  if (!memberId) return { status: "not_found" as const, scan: parsed };
  const summary = await loadSummary(memberId);
  if (!summary) return failure();
  logAdminAudit(access, {
    action: "membership.member_open",
    target: summary.id,
    details: { tokenTail: tokenTail(summary.cardToken) },
  });
  return { status: "ok" as const, summary };
}

export async function searchMembers(input: { q: string }) {
  await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
  const query = input.q.trim();
  const safeName = query.replace(/[%_\\]/g, "").slice(0, 40);
  if (query.length < 2) return { status: "ok" as const, members: [] };
  if (!normalizeMemberPhone(query) && safeName.trim().length < 2) {
    return { status: "ok" as const, members: [] };
  }

  const supabase = getAdminClient();
  const phone = normalizeMemberPhone(query);
  let request = supabase
    .from("members")
    .select("id, name, phone, member_code")
    .limit(8);

  request = phone
    ? request.eq("phone", phone)
    : request.ilike("name", `%${safeName}%`);

  const { data, error } = await request;
  if (error) return failure();
  return {
    status: "ok" as const,
    members: (data ?? []).map((member) => ({
      id: member.id,
      name: member.name,
      phone: member.phone,
      memberCode: member.member_code,
    })),
  };
}

export async function getMember(memberId: string) {
  await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
  if (!idSchema.safeParse(memberId).success) return failure();
  const summary = await loadSummary(memberId);
  if (!summary) return { status: "not_found" as const };
  return { status: "ok" as const, summary };
}

export async function listRecentMembers() {
  await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
  const supabase = getAdminClient();
  const { data, error } = await supabase.rpc("list_recent_members", { p_limit: 8 });
  if (error) return failure();
  return { status: "ok" as const, members: data ?? [] };
}

export interface ListMembersInput {
  page?: number;
  query?: string;
  tier?: string;
}

export interface ListMembersResult {
  status: "ok";
  page: AdminPage<MemberListRow>;
  followUp: { nearReward: MemberListRow[]; frequent: MemberListRow[] };
}

const EMPTY_FOLLOW_UP: ListMembersResult["followUp"] = { nearReward: [], frequent: [] };

export async function listMembers(
  input: ListMembersInput = {},
): Promise<ListMembersResult | MemberActionError> {
  await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
  const query = (input.query ?? "").trim();
  const tier = input.tier ?? "all";
  // The directory shows "Siap follow up" only on the unfiltered list.
  const showFollowUp = !query && tier === "all";
  const [page, followUp] = await Promise.all([
    loadMemberListPage({ query, tier, page: input.page ?? 1 }),
    showFollowUp ? loadMemberFollowUp() : EMPTY_FOLLOW_UP,
  ]);
  if (!page || !followUp) return failure();
  return { status: "ok", page, followUp };
}

export interface ListStampLogInput {
  page?: number;
  query?: string;
  status?: string;
  from?: string;
  to?: string;
}

export async function listStampLog(
  input: ListStampLogInput = {},
): Promise<{ status: "ok"; page: AdminPage<StampLogRow> } | MemberActionError> {
  await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
  const filter = normalizeStampLogFilter(input);
  const rows = await loadStampLogRows(filter);
  if (!rows) return failure();
  return {
    status: "ok",
    page: paginateStampLog(filterStampLog(rows, filter), Number(input.page) || 1),
  };
}

export async function listStampServices() {
  await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from("services")
    .select("id, name, duration")
    .eq("is_active", true)
    .order("name", { ascending: true });
  if (error) return failure();
  return { status: "ok" as const, services: data ?? [] };
}

export async function registerMember(input: {
  name: string;
  phone: string;
  birthDate: string;
  waConsent: boolean;
}) {
  const access = await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
  const name = nameSchema.safeParse(input.name);
  const phone = normalizeMemberPhone(input.phone);
  if (!name.success || !phone || !isRealBirthDate(input.birthDate)) {
    return { status: "invalid" as const };
  }

  const tooYoung = await checkMemberAge(input.birthDate);
  if (tooYoung) return birthDateError(tooYoung);

  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from("members")
    .insert({
      name: name.data,
      phone,
      birth_date: input.birthDate,
      wa_consent: input.waConsent,
      wa_consent_at: input.waConsent ? new Date().toISOString() : null,
      source: "cashier",
      created_by: access.userId,
    })
    .select("id")
    .single();

  if (error) {
    if (error.code === "23505") {
      const { data: existing, error: lookupError } = await supabase
        .from("members")
        .select("id, name")
        .eq("phone", phone)
        .maybeSingle();
      if (lookupError) return failure();
      if (!existing) return { status: "error" as const };
      return {
        status: "duplicate" as const,
        memberId: existing.id,
        name: existing.name,
      };
    }
    const rejected = await birthDateRejection(error);
    return rejected ? birthDateError(rejected) : failure();
  }

  logAdminAudit(access, {
    action: "membership.member_register",
    target: data.id,
  });
  const summary = await loadSummary(data.id);
  return summary
    ? { status: "ok" as const, summary }
    : { status: "created" as const, memberId: data.id };
}

const PROFILE_AUDIT_FIELDS = ["name", "phone", "birth_date", "wa_consent"] as const;
export type MemberProfileAuditField = (typeof PROFILE_AUDIT_FIELDS)[number];

export interface MemberProfileAuditRow {
  id: string;
  field: MemberProfileAuditField;
  oldValue: string | null;
  newValue: string | null;
  changedByEmail: string | null;
  changedByRole: string | null;
  createdAt: string;
}

function isProfileAuditField(value: string): value is MemberProfileAuditField {
  return (PROFILE_AUDIT_FIELDS as readonly string[]).includes(value);
}

export async function updateMember(input: {
  memberId: string;
  name: string;
  phone: string;
  birthDate: string;
  waConsent: boolean;
}) {
  const access = await requireAdminPermission(AdminPermission.MEMBERS_SETTINGS);
  if (!idSchema.safeParse(input.memberId).success) return failure();
  const name = nameSchema.safeParse(input.name);
  const phone = normalizeMemberPhone(input.phone);
  if (!name.success || !phone || !isRealBirthDate(input.birthDate)) {
    return { status: "invalid" as const };
  }

  const tooYoung = await checkMemberAge(input.birthDate, input.memberId);
  if (tooYoung) return birthDateError(tooYoung);

  const supabase = getAdminClient();
  const { data, error } = await supabase.rpc("member_update_profile", {
    p_member_id: input.memberId,
    p_name: name.data,
    p_phone: phone,
    p_birth_date: input.birthDate,
    p_wa_consent: input.waConsent,
    p_changed_by: access.userId,
    p_changed_by_email: access.email || null,
    p_changed_by_role: access.role,
  });
  if (error) {
    const rejected = await birthDateRejection(error);
    return rejected ? birthDateError(rejected) : failure();
  }

  const body = asRecord(data);
  const status = body ? text(body.status) : null;
  if (status === "not_found") return { status: "not_found" as const };
  if (status === "duplicate") {
    return { status: "duplicate" as const, message: "Nomor ini sudah dipakai member lain" };
  }
  if (status !== "ok" && status !== "unchanged") return failure();

  if (status === "ok") {
    const fields = Array.isArray(body?.fields)
      ? body.fields.filter((field): field is MemberProfileAuditField =>
          typeof field === "string" && isProfileAuditField(field),
        )
      : [];
    logAdminAudit(access, {
      action: "membership.member_update",
      target: input.memberId,
      details: { fields },
    });
  }

  const summary = await loadSummary(input.memberId);
  return summary
    ? { status: "ok" as const, summary }
    : { status: "saved" as const, memberId: input.memberId };
}

export async function listMemberProfileAudit(memberId: string) {
  await requireAdminPermission(AdminPermission.MEMBERS_SETTINGS);
  if (!idSchema.safeParse(memberId).success) return failure();
  const { data, error } = await getAdminClient()
    .from("member_profile_audit")
    .select("id, field, old_value, new_value, changed_by_email, changed_by_role, created_at")
    .eq("member_id", memberId)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) return failure();
  return {
    status: "ok" as const,
    rows: (data ?? []).flatMap((row) => {
      if (!isProfileAuditField(row.field)) return [];
      return [
        {
          id: row.id,
          field: row.field,
          oldValue: row.old_value,
          newValue: row.new_value,
          changedByEmail: row.changed_by_email,
          changedByRole: row.changed_by_role,
          createdAt: row.created_at,
        } satisfies MemberProfileAuditRow,
      ];
    }),
  };
}

export async function addStamp(input: {
  memberId: string;
  serviceId: string;
  confirmSameDay?: boolean;
}) {
  const access = await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
  if (
    !idSchema.safeParse(input.memberId).success ||
    !idSchema.safeParse(input.serviceId).success
  ) {
    return { status: "invalid" as const };
  }

  const supabase = getAdminClient();
  const { data, error } = await supabase.rpc("member_add_stamp", {
    p_member_id: input.memberId,
    p_service_id: input.serviceId,
    p_admin_id: access.userId,
    p_confirm_same_day: input.confirmSameDay === true,
  });
  if (error) return failure();
  const body = asRecord(data);
  const status = text(body?.status);
  if (status === "ok") {
    logAdminAudit(access, {
      action: "membership.stamp_add",
      target: text(body?.stamp_id) ?? input.memberId,
      details: { memberId: input.memberId, count: body?.count },
    });
  }
  // The stamp changed the card (or the cap was hit): send the fresh summary
  // back so the cashier view does not need another round trip.
  const summary =
    status === "ok" || status === "capped" ? await loadSummary(input.memberId) : null;
  return {
    status: status ?? "error",
    stampId: text(body?.stamp_id),
    count: numberValue(body?.count),
    serviceName: text(body?.service_name),
    tierBefore: numberValue(body?.tier_before),
    tierAfter: numberValue(body?.tier_after),
    openedReward: text(body?.opened_reward),
    resetOn: text(body?.reset_on),
    createdAt: text(body?.created_at),
    summary,
  };
}

export async function voidStamp(input: { stampId: string }) {
  const access = await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
  if (!idSchema.safeParse(input.stampId).success) {
    return { status: "invalid" as const };
  }
  const supabase = getAdminClient();
  const { data, error } = await supabase.rpc("member_void_stamp", {
    p_stamp_id: input.stampId,
    p_admin_id: access.userId,
  });
  if (error) return failure();
  const body = asRecord(data);
  if (body?.status === "ok") {
    logAdminAudit(access, {
      action: "membership.stamp_void",
      target: input.stampId,
      details: { memberId: text(body.member_id) },
    });
  }
  const memberId = text(body?.member_id);
  const summary = body?.status === "ok" && memberId ? await loadSummary(memberId) : null;
  return { status: text(body?.status) ?? "error", memberId, summary };
}

const reasonSchema = z
  .string()
  .trim()
  .max(STAMP_REASON_MAX)
  .optional()
  .transform((value) => (value ? value : null));

const visitDateSchema = birthDateSchema.refine(isCalendarDay);

function correctionAuthor(access: Awaited<ReturnType<typeof requireAdminPermission>>) {
  return {
    p_changed_by: access.userId,
    p_changed_by_email: access.email || null,
    p_changed_by_role: access.role,
  };
}

function periodContext(body: Record<string, unknown> | null) {
  return { cycleStart: text(body?.cycle_start), resetOn: text(body?.reset_on) };
}

export async function listStampHistory(memberId: string) {
  await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
  if (!idSchema.safeParse(memberId).success) return failure();
  const { data, error } = await getAdminClient().rpc("list_member_stamp_history", {
    p_member_id: memberId,
  });
  if (error) return failure();
  if (asRecord(data)?.status === "not_found") return { status: "not_found" as const };
  const history = parseStampHistory(data);
  if (!history) return failure();
  return { status: "ok" as const, history };
}

export async function correctVoidStamp(input: {
  stampId: string;
  reason?: string;
  confirmClaimed?: boolean;
}) {
  const access = await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
  const reason = reasonSchema.safeParse(input.reason);
  if (!idSchema.safeParse(input.stampId).success || !reason.success) {
    return { status: "invalid" as const };
  }
  const { data, error } = await getAdminClient().rpc("member_correct_void_stamp", {
    p_stamp_id: input.stampId,
    p_confirm_claimed: input.confirmClaimed === true,
    p_reason: reason.data,
    ...correctionAuthor(access),
  });
  if (error) return failure();
  const body = asRecord(data);
  const status = text(body?.status) ?? "error";
  const claims = parseKeptClaims(body?.claims ?? body?.claims_kept);
  if (status === "ok") {
    logAdminAudit(access, {
      action: "membership.stamp_correct_void",
      target: input.stampId,
      details: {
        memberId: text(body?.member_id),
        count: numberValue(body?.count),
        claimsKept: claims.map((claim) => claim.milestone),
      },
    });
  }
  return {
    status,
    memberId: text(body?.member_id),
    count: numberValue(body?.count) ?? numberValue(body?.count_after),
    claims,
    cycleStart: text(body?.cycle_start),
    pastPeriod: body?.past_period === true,
    tierBefore: numberValue(body?.tier_before),
    tierAfter: numberValue(body?.tier_after),
  };
}

export async function correctStampService(input: {
  stampId: string;
  serviceId: string;
  reason?: string;
}) {
  const access = await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
  const reason = reasonSchema.safeParse(input.reason);
  if (
    !idSchema.safeParse(input.stampId).success ||
    !idSchema.safeParse(input.serviceId).success ||
    !reason.success
  ) {
    return { status: "invalid" as const };
  }
  const { data, error } = await getAdminClient().rpc("member_correct_stamp_service", {
    p_stamp_id: input.stampId,
    p_service_id: input.serviceId,
    p_reason: reason.data,
    ...correctionAuthor(access),
  });
  if (error) return failure();
  const body = asRecord(data);
  const status = text(body?.status) ?? "error";
  if (status === "ok") {
    logAdminAudit(access, {
      action: "membership.stamp_correct_service",
      target: input.stampId,
      details: { memberId: text(body?.member_id) },
    });
  }
  return { status, memberId: text(body?.member_id), serviceName: text(body?.service_name) };
}

export async function correctStampDate(input: {
  stampId: string;
  visitDate: string;
  reason?: string;
  confirmSameDay?: boolean;
}) {
  const access = await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
  const reason = reasonSchema.safeParse(input.reason);
  if (
    !idSchema.safeParse(input.stampId).success ||
    !visitDateSchema.safeParse(input.visitDate).success ||
    !reason.success
  ) {
    return { status: "invalid" as const };
  }
  const { data, error } = await getAdminClient().rpc("member_correct_stamp_date", {
    p_stamp_id: input.stampId,
    p_visit_date: input.visitDate,
    p_confirm_same_day: input.confirmSameDay === true,
    p_reason: reason.data,
    ...correctionAuthor(access),
  });
  if (error) return failure();
  const body = asRecord(data);
  const status = text(body?.status) ?? "error";
  if (status === "ok") {
    logAdminAudit(access, {
      action: "membership.stamp_correct_date",
      target: input.stampId,
      details: { memberId: text(body?.member_id) },
    });
  }
  return {
    status,
    memberId: text(body?.member_id),
    serviceName: text(body?.service_name),
    ...periodContext(body),
  };
}

export async function addPastStamp(input: {
  memberId: string;
  serviceId: string;
  visitDate: string;
  reason?: string;
  confirmSameDay?: boolean;
}) {
  const access = await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
  const reason = reasonSchema.safeParse(input.reason);
  if (
    !idSchema.safeParse(input.memberId).success ||
    !idSchema.safeParse(input.serviceId).success ||
    !visitDateSchema.safeParse(input.visitDate).success ||
    !reason.success
  ) {
    return { status: "invalid" as const };
  }
  const { data, error } = await getAdminClient().rpc("member_add_past_stamp", {
    p_member_id: input.memberId,
    p_service_id: input.serviceId,
    p_visit_date: input.visitDate,
    p_confirm_same_day: input.confirmSameDay === true,
    p_reason: reason.data,
    ...correctionAuthor(access),
  });
  if (error) return failure();
  const body = asRecord(data);
  const status = text(body?.status) ?? "error";
  if (status === "ok") {
    logAdminAudit(access, {
      action: "membership.stamp_add_past",
      target: text(body?.stamp_id) ?? input.memberId,
      details: { memberId: input.memberId, count: numberValue(body?.count) },
    });
  }
  return {
    status,
    stampId: text(body?.stamp_id),
    count: numberValue(body?.count),
    serviceName: text(body?.service_name),
    openedReward: text(body?.opened_reward),
    pastPeriod: body?.past_period === true,
    tierBefore: numberValue(body?.tier_before),
    tierAfter: numberValue(body?.tier_after),
    ...periodContext(body),
  };
}

export async function claimReward(input: {
  memberId: string;
  milestone: number;
  serviceId?: string;
  serviceName?: string;
  expectedName: string;
}) {
  const access = await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
  const service = chosenService(input);
  const expectedName = z.string().trim().min(1).max(40).safeParse(input.expectedName);
  if (
    !idSchema.safeParse(input.memberId).success ||
    !milestones.includes(input.milestone as (typeof milestones)[number]) ||
    !service ||
    !expectedName.success
  ) {
    return { status: "invalid" as const };
  }

  const supabase = getAdminClient();
  const { data, error } = await supabase.rpc("member_claim_reward_for_service", {
    p_member_id: input.memberId,
    p_milestone: input.milestone,
    ...service,
    p_admin_id: access.userId,
    p_expected_name: expectedName.data,
  });
  if (error) return failure();
  const body = asRecord(data);
  if (body?.status === "ok") {
    logAdminAudit(access, {
      action: "membership.reward_claim",
      target: text(body.claim_id) ?? input.memberId,
      details: { memberId: input.memberId, milestone: input.milestone },
    });
  }
  const summary = body?.status === "ok" ? await loadSummary(input.memberId) : null;
  return {
    status: text(body?.status) ?? "error",
    claimId: text(body?.claim_id),
    rewardName: text(body?.reward_name),
    summary,
  };
}

export async function voidClaim(input: { claimId: string }) {
  const access = await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
  if (!idSchema.safeParse(input.claimId).success) {
    return { status: "invalid" as const };
  }
  const supabase = getAdminClient();
  const { data, error } = await supabase.rpc("member_void_claim", {
    p_claim_id: input.claimId,
    p_admin_id: access.userId,
  });
  if (error) return failure();
  const body = asRecord(data);
  if (body?.status === "ok") {
    logAdminAudit(access, {
      action: "membership.reward_claim_void",
      target: input.claimId,
      details: { memberId: text(body.member_id) },
    });
  }
  const memberId = text(body?.member_id);
  const summary = body?.status === "ok" && memberId ? await loadSummary(memberId) : null;
  return { status: text(body?.status) ?? "error", memberId, summary };
}

export async function redeemBirthday(input: {
  memberId: string;
  serviceId?: string;
  serviceName?: string;
}) {
  const access = await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
  const service = chosenService(input);
  if (!idSchema.safeParse(input.memberId).success || !service) {
    return { status: "invalid" as const };
  }
  const supabase = getAdminClient();
  const { data, error } = await supabase.rpc("member_redeem_birthday_for_service", {
    p_member_id: input.memberId,
    ...service,
    p_admin_id: access.userId,
  });
  if (error) return failure();
  const body = asRecord(data);
  if (body?.status === "ok") {
    logAdminAudit(access, {
      action: "membership.birthday_redeem",
      target: text(body.redemption_id) ?? input.memberId,
      details: { memberId: input.memberId },
    });
  }
  const summary = body?.status === "ok" ? await loadSummary(input.memberId) : null;
  return {
    status: text(body?.status) ?? "error",
    windowStart: text(body?.window_start),
    windowEnd: text(body?.window_end),
    summary,
  };
}

export async function getMemberWaLink(input: {
  memberId: string;
  kind: "card";
}) {
  await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
  if (!idSchema.safeParse(input.memberId).success) return failure();
  const summary = await loadSummary(input.memberId);
  if (!summary) return { status: "not_found" as const };
  let url: string;
  try {
    url = memberCardUrl(summary.cardToken);
  } catch {
    return failure();
  }
  const message = `Halo ${firstName(summary.name)}, ini link kartu member Kalanara kamu: ${url}\nSimpan link ini buat buka QR-nya kapan aja.`;
  const link = whatsAppLink(summary.phone, message);
  if (!link) return { status: "invalid_phone" as const };
  return { status: "ok" as const, url: link };
}

export async function rotateCardToken(input: { memberId: string }) {
  const access = await requireAdminPermission(AdminPermission.MEMBERS_SETTINGS);
  if (!idSchema.safeParse(input.memberId).success) {
    return { status: "invalid" as const };
  }
  const supabase = getAdminClient();
  const { data, error } = await supabase.rpc("member_rotate_card_token", {
    p_member_id: input.memberId,
    p_admin_id: access.userId,
  });
  if (error || typeof data !== "string") return failure();
  logAdminAudit(access, {
    action: "membership.card_rotate",
    target: input.memberId,
    details: { tokenTail: tokenTail(data) },
  });
  const summary = await loadSummary(input.memberId);
  if (!summary) return { status: "rotated" as const, cardToken: data };
  return { status: "ok" as const, summary };
}

export async function listFollowups() {
  await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
  const supabase = getAdminClient();
  const { data, error } = await supabase.rpc("list_member_followups");
  if (error) return failure();

  const today = jakartaDateISO();
  const dayStart = new Date(`${today}T00:00:00+07:00`).toISOString();
  const dayEnd = new Date(`${today}T23:59:59.999+07:00`).toISOString();
  const { data: marked, error: markedError } = await supabase
    .from("member_followups")
    .select("member_id, stage, anchor_date, marked_at")
    .gte("marked_at", dayStart)
    .lte("marked_at", dayEnd);
  if (markedError) return failure();

  const sentToday = (marked ?? []).filter(
    (row) => row.marked_at && jakartaDateISO(new Date(row.marked_at)) === today,
  );
  const sentKeys = new Set(
    sentToday.map((row) => `${row.member_id}:${row.stage}:${row.anchor_date}`),
  );
  const due = (data ?? []).filter(
    (row) => !sentKeys.has(`${row.member_id}:${row.stage}:${row.anchor_date}`),
  );
  const sentIds = [...new Set(sentToday.map((row) => row.member_id))];
  const peopleResult = sentIds.length
    ? await supabase.from("members").select("id, name, phone").in("id", sentIds)
    : { data: [], error: null };
  if (peopleResult.error) return failure();
  const people = peopleResult.data;
  const peopleById = new Map((people ?? []).map((person) => [person.id, person]));

  return {
    status: "ok" as const,
    rows: [
      ...due.map((row) => ({ ...row, markedAt: null as string | null })),
      ...sentToday.map((row) => {
        const person = peopleById.get(row.member_id);
        return {
          member_id: row.member_id,
          name: person?.name ?? "",
          phone: person?.phone ?? "",
          stage: row.stage,
          anchor_date: row.anchor_date,
          last_service_name: "",
          stamp_count: 0,
          effective_tier: 0,
          days_since: 0,
          markedAt: row.marked_at,
        };
      }),
    ],
  };
}

export async function markFollowupSent(input: {
  memberId: string;
  stage: string;
  anchorDate: string;
}) {
  const access = await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
  if (!isFollowupKey(input)) return { status: "invalid" as const };
  const supabase = getAdminClient();
  const { data: due, error: dueError } = await supabase.rpc("member_followup_is_due", {
    p_member_id: input.memberId,
    p_stage: input.stage,
    p_anchor_date: input.anchorDate,
  });
  if (dueError) return failure();
  const stillDue = due === true;
  if (!stillDue) {
    const { data: existing, error: existingError } = await supabase
      .from("member_followups")
      .select("marked_at")
      .eq("member_id", input.memberId)
      .eq("stage", input.stage)
      .eq("anchor_date", input.anchorDate)
      .maybeSingle();
    if (existingError) return failure();
    if (existing?.marked_at) {
      return { status: "already_marked" as const, markedAt: existing.marked_at };
    }
    return { status: "not_due" as const };
  }
  const markedAt = new Date().toISOString();
  const { error } = await supabase.from("member_followups").insert({
    member_id: input.memberId,
    stage: input.stage,
    anchor_date: input.anchorDate,
    marked_by: access.userId,
    marked_at: markedAt,
  });
  if (error) {
    if (error.code === "23505") {
      const { data: existing } = await supabase
        .from("member_followups")
        .select("marked_at")
        .eq("member_id", input.memberId)
        .eq("stage", input.stage)
        .eq("anchor_date", input.anchorDate)
        .maybeSingle();
      return { status: "already_marked" as const, markedAt: existing?.marked_at ?? null };
    }
    return failure();
  }
  return { status: "ok" as const, markedAt };
}

export async function undoFollowupSent(input: {
  memberId: string;
  stage: string;
  anchorDate: string;
  markedAt: string;
}) {
  await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
  if (!isFollowupKey(input) || !input.markedAt) return { status: "invalid" as const };
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from("member_followups")
    .delete()
    .eq("member_id", input.memberId)
    .eq("stage", input.stage)
    .eq("anchor_date", input.anchorDate)
    .eq("marked_at", input.markedAt)
    .select("member_id");
  if (error) return failure();
  if (!data?.length) return { status: "stale" as const };
  return { status: "ok" as const };
}

export async function getFollowupTemplates() {
  await requireAdminPermission(AdminPermission.MEMBERS_SETTINGS);
  const supabase = getAdminClient();
  const keys = Object.values(FOLLOWUP_TEMPLATE_KEYS);
  const { data, error } = await supabase
    .from("site_settings")
    .select("key, value")
    .in("key", keys);
  if (error) return failure();
  const stored = new Map((data ?? []).map((row) => [row.key, row.value]));
  const templates = (Object.keys(FOLLOWUP_TEMPLATE_KEYS) as FollowupTemplateStage[]).map(
    (stage) => ({
      stage,
      text: stored.get(FOLLOWUP_TEMPLATE_KEYS[stage]) ?? DEFAULT_FOLLOWUP_TEMPLATES[stage],
    }),
  );
  return { status: "ok" as const, templates };
}

export async function updateFollowupTemplate(input: { stage: string; text: string }) {
  await requireAdminPermission(AdminPermission.MEMBERS_SETTINGS);
  if (!isTemplateStage(input.stage)) return { status: "invalid" as const };
  const textValue = input.text.trim();
  if (textValue.length < 1 || textValue.length > 600) {
    return { status: "invalid" as const };
  }
  const supabase = getAdminClient();
  const { error } = await supabase.from("site_settings").upsert(
    {
      key: FOLLOWUP_TEMPLATE_KEYS[input.stage],
      value: textValue,
      description: `Follow-up WhatsApp template for ${input.stage}`,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" },
  );
  if (error) return failure();
  return { status: "ok" as const };
}

export async function buildFollowupMessage(input: {
  memberId: string;
  stage: FollowupTemplateStage;
}) {
  await requireAdminPermission(AdminPermission.MEMBERS_OPERATE);
  if (!isTemplateStage(input.stage)) return { status: "invalid" as const };
  const summary = await loadSummary(input.memberId);
  if (!summary) return failure();
  if (!summary.waConsent) return { status: "no_consent" as const };
  if (input.stage === "birthday" && summary.birthday.redeemed) {
    const greeting = `Selamat ulang tahun, ${firstName(summary.name)}! Semoga sehat dan bahagia selalu.`;
    const url = whatsAppLink(summary.phone, greeting);
    if (!url) return { status: "invalid_phone" as const, text: greeting };
    return { status: "ok" as const, url, text: greeting };
  }
  const supabase = getAdminClient();
  const { data: templateRow, error } = await supabase
    .from("site_settings")
    .select("value")
    .eq("key", FOLLOWUP_TEMPLATE_KEYS[input.stage])
    .maybeSingle();
  if (error) return failure();
  const storedTemplate = templateRow?.value || DEFAULT_FOLLOWUP_TEMPLATES[input.stage];
  const next = nextUnclaimedMilestone(summary);
  // next is also null below 30 when every reward left was claimed before a
  // stamp void; only a real 30-stamp period is "penuh".
  const template =
    next == null
      ? storedTemplate.replace(
          /tinggal \{sisa\} lagi buat \{reward_berikutnya\}/g,
          summary.stampCount >= 30
            ? "stamp periode ini sudah penuh"
            : "reward periode ini sudah diklaim semua",
        )
      : storedTemplate;
  let link = "";
  try {
    link = memberCardUrl(summary.cardToken);
  } catch {
    return failure();
  }
  const nextReward = summary.rewards.find((reward) => reward.milestone === next);
  const textValue = fillFollowupTemplate(template, {
    nama: firstName(summary.name),
    treatment: summary.lastTreatment?.serviceName || "treatment",
    stamp: String(summary.stampCount),
    sisa:
      next != null
        ? String(next - summary.stampCount)
        : summary.stampCount >= 30
          ? "sudah penuh"
          : "nggak ada",
    reward_berikutnya: next == null
      ? "periode berikutnya"
      : nextReward?.name || "reward berikutnya",
    link_kartu: link,
    tanggal_akhir: summary.birthday.windowEnd,
  });
  const url = whatsAppLink(summary.phone, textValue);
  if (!url) return { status: "invalid_phone" as const, text: textValue };
  return { status: "ok" as const, url, text: textValue };
}

export async function getRewards() {
  await requireAdminPermission(AdminPermission.MEMBERS_SETTINGS);
  const supabase = getAdminClient();
  const [{ data, error }, counts] = await Promise.all([
    supabase.from("member_rewards").select("milestone, name, note, updated_at").order("milestone"),
    supabase.rpc("member_reward_reached_counts"),
  ]);
  if (error || counts.error) return failure();
  const reached = new Map(
    (counts.data ?? []).map((row) => [row.milestone, row.reached_count]),
  );
  return {
    status: "ok" as const,
    rows: (data ?? []).map((row) => ({
      milestone: row.milestone,
      name: row.name ?? "",
      note: row.note ?? "",
      updatedAt: row.updated_at ?? "",
      reachedCount: reached.get(row.milestone) ?? 0,
    })),
  };
}

const rewardRowsSchema = z.object({
  rows: z
    .array(
      z.object({
        milestone: z.union([
          z.literal(5),
          z.literal(10),
          z.literal(15),
          z.literal(20),
          z.literal(25),
          z.literal(30),
        ]),
        name: z.string().max(40),
        note: z.string().max(80),
        updatedAt: z.string().min(1),
      }),
    )
    .min(1)
    .max(6)
    .refine((rows) => new Set(rows.map((row) => row.milestone)).size === rows.length),
});

export async function saveRewards(input: {
  rows: Array<{ milestone: number; name: string; note: string; updatedAt: string }>;
}) {
  const access = await requireAdminPermission(AdminPermission.MEMBERS_SETTINGS);
  const parsed = rewardRowsSchema.safeParse(input);
  if (!parsed.success) return { status: "invalid" as const };
  const supabase = getAdminClient();
  const { data, error } = await supabase.rpc("member_save_rewards", {
    p_admin_id: access.userId,
    p_rows: parsed.data.rows.map((row) => ({
      milestone: row.milestone,
      name: row.name,
      note: row.note,
      updated_at: row.updatedAt,
    })),
  });
  if (error) return failure();
  const body = asRecord(data);
  if (text(body?.status) === "conflict") {
    const latest = await getRewards();
    if (latest.status !== "ok") return { status: "conflict" as const };
    return { status: "conflict" as const, milestone: body?.milestone ?? null, rows: latest.rows };
  }
  if (text(body?.status) !== "ok") return { status: "invalid" as const };
  logAdminAudit(access, {
    action: "membership.reward_save",
    target: "member_rewards",
  });
  const saved = await getRewards();
  if (saved.status !== "ok") return { status: "saved" as const };
  return saved;
}

export async function getSignupQr() {
  await requireAdminPermission(AdminPermission.MEMBERS_SETTINGS);
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from("member_signup_qr")
    .select("id, token, created_at")
    .is("revoked_at", null)
    .maybeSingle();
  if (error || !data) return failure();

  const monthStart = `${jakartaDateISO().slice(0, 7)}-01`;
  const [{ data: signups, error: signupError }, monthResult] = await Promise.all([
    supabase
      .from("members")
      .select("id, name, created_at")
      .eq("source", "self_signup")
      .order("created_at", { ascending: false })
      .limit(6),
    supabase
      .from("members")
      .select("id", { count: "exact", head: true })
      .eq("source", "self_signup")
      .gte("created_at", `${monthStart}T00:00:00+07:00`),
  ]);
  if (signupError || monthResult.error) return failure();

  const recent = signups ?? [];
  const ids = recent.map((member) => member.id);
  const statusResult = ids.length
    ? await supabase
        .from("member_status")
        .select("member_id, stamp_count")
        .in("member_id", ids)
    : { data: [], error: null };
  if (statusResult.error) return failure();
  const stampCounts = new Map(
    (statusResult.data ?? []).map((row) => [row.member_id, row.stamp_count]),
  );

  let url = "";
  try {
    url = signupPageUrl(data.token);
  } catch {
    return failure();
  }

  const monthCount = monthResult.count ?? 0;

  return {
    status: "ok" as const,
    url,
    createdAt: data.created_at,
    monthCount,
    recent: recent.map((member) => ({
      id: member.id,
      name: member.name,
      createdAt: member.created_at,
      stampCount: stampCounts.get(member.id) ?? 0,
    })),
  };
}

export async function regenerateSignupQr() {
  const access = await requireAdminPermission(AdminPermission.MEMBERS_SETTINGS);
  const supabase = getAdminClient();
  const { data, error } = await supabase.rpc("member_regenerate_signup_qr", {
    p_admin_id: access.userId,
  });
  if (error || !data) return failure();
  logAdminAudit(access, {
    action: "membership.signup_qr_regenerate",
    target: data.id,
    details: { tokenTail: tokenTail(data.token) },
  });
  const refreshed = await getSignupQr();
  if (refreshed.status === "ok") return refreshed;
  try {
    return {
      status: "rotated" as const,
      url: signupPageUrl(data.token),
      createdAt: data.created_at,
    };
  } catch {
    return failure();
  }
}

export async function getFollowUpBadgeCount() {
  try {
    const result = await listFollowups();
    if (result.status !== "ok") return 0;
    return result.rows.filter((row) => !row.markedAt).length;
  } catch {
    return 0;
  }
}

const selfSignupSchema = z.object({
  qrToken: z.string().trim().regex(/^[0-9a-f]{32}$/i),
  name: nameSchema,
  phone: z.string().trim().min(8).max(24),
  birthDate: birthDateSchema,
  waConsent: z.boolean(),
  website: z.string().optional(),
});

export async function selfSignup(input: {
  qrToken: string;
  name: string;
  phone: string;
  birthDate: string;
  waConsent: boolean;
  website?: string;
}) {
  const ip = await clientIp();
  if (!signupIpLimiter(ip)) return { status: "rate_limited" as const, retryAfterMinutes: 15 };

  const parsed = selfSignupSchema.safeParse(input);
  if (!parsed.success) return { status: "invalid" as const };
  if ((parsed.data.website ?? "").trim().length > 0) {
    return { status: "ok" as const };
  }

  const phone = normalizeMemberPhone(parsed.data.phone);
  if (!phone || !isRealBirthDate(parsed.data.birthDate)) {
    return { status: "invalid" as const };
  }

  const supabase = getAdminClient();
  const qrState = await loadPublicSignupQr(parsed.data.qrToken);
  if (qrState === "error") return failure();
  if (qrState === "invalid") return { status: "invalid_qr" as const };
  const tooYoung = await checkMemberAge(parsed.data.birthDate);
  if (tooYoung) return birthDateError(tooYoung);
  if (!signupPhoneLimiter(phone)) return { status: "rate_limited" as const, retryAfterMinutes: 60 };
  const { data, error } = await supabase.rpc("member_self_signup", {
    p_qr_token: parsed.data.qrToken.toLowerCase(),
    p_name: parsed.data.name,
    p_phone: phone,
    p_birth_date: parsed.data.birthDate,
    p_wa_consent: parsed.data.waConsent,
  });
  if (error) {
    const rejected = await birthDateRejection(error);
    return rejected ? birthDateError(rejected) : failure();
  }
  const body = asRecord(data);
  if (body?.status === "duplicate") return { status: "duplicate" as const };
  if (body?.status === "invalid_qr") return { status: "invalid_qr" as const };
  if (body?.status === "retry") return failure();
  const cardToken = text(body?.card_token);
  if (body?.status !== "ok" || !cardToken) return failure();
  return { status: "ok" as const, cardPath: `/m/${cardToken}?baru=1` };
}

export async function loadPublicMember(
  token: string,
): Promise<
  { status: "ok"; summary: MemberSummary } | { status: "missing" } | { status: "error" }
> {
  if (!/^[0-9a-f]{48}$/i.test(token)) return { status: "missing" };
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from("members")
    .select("id")
    .eq("card_token", token.toLowerCase())
    .maybeSingle();
  if (error) return { status: "error" };
  if (!data) return { status: "missing" };
  const summary = await loadSummary(data.id);
  if (!summary) return { status: "error" };
  if (summary.cardToken !== token.toLowerCase()) return { status: "missing" };
  return { status: "ok", summary };
}

export async function loadPublicSignupQr(
  token: string,
): Promise<"active" | "invalid" | "error"> {
  if (!/^[0-9a-f]{32}$/i.test(token)) return "invalid";
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from("member_signup_qr")
    .select("id")
    .eq("token", token.toLowerCase())
    .is("revoked_at", null)
    .maybeSingle();
  if (error) return "error";
  return data ? "active" : "invalid";
}

async function loadSummary(memberId: string): Promise<MemberSummary | null> {
  const supabase = getAdminClient();
  const [{ data, error }, tiers] = await Promise.all([
    supabase.rpc("get_member_summary", { p_member_id: memberId }),
    loadMemberTiers(),
  ]);
  if (error) return null;
  const summary = parseMemberSummary(data, tiers);
  return summary && { ...summary, tiers };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function numberValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function isTemplateStage(value: string): value is FollowupTemplateStage {
  return Object.prototype.hasOwnProperty.call(FOLLOWUP_TEMPLATE_KEYS, value);
}

function isFollowupKey(input: {
  memberId: string;
  stage: string;
  anchorDate: string;
}): input is { memberId: string; stage: (typeof followupStages)[number]; anchorDate: string } {
  return (
    idSchema.safeParse(input.memberId).success &&
    followupStages.includes(input.stage as (typeof followupStages)[number]) &&
    birthDateSchema.safeParse(input.anchorDate).success
  );
}
