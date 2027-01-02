import "server-only";

import { z } from "zod";
import { normalizeMemberPhone } from "@/lib/membership/phone";
import { loadMemberTiers, type BirthDateRejection } from "@/lib/membership/settings-data";
import { parseMemberSummary, type MemberSummary } from "@/lib/membership/summary";
import { tryAppBaseUrl } from "@/lib/membership/urls";
import { getAdminClient } from "@/lib/supabase/admin";
import {
  maskPhoneTail,
  PANEL_IDEMPOTENCY_TTL_MS,
  panelFail,
  throwDbError,
  type PanelAudit,
  type PanelContext,
  type PanelOutcome,
} from "@/lib/panel/route";

// Postgres accepts any 8-4-4-4-12 hex id; z.guid() matches that (some
// hand-seeded service ids fail the stricter RFC uuid check).
export const panelIdSchema = z.guid();

export const panelNameSchema = z.string().trim().min(1).max(40);
export const panelServiceNameSchema = z.string().trim().min(1).max(80);
/** Optional service id. null counts as absent. */
export const panelOptionalServiceIdSchema = panelIdSchema.nullish();
export const panelReasonSchema = z.string().trim().min(1).max(200);

/** Receipt (nota) ids from the panel: one receipt, one key. */
export const RECEIPT_KEY_PATTERN = /^[A-Za-z0-9_.:-]{1,120}$/;

/** The member summary as the panel sees it: the card link, not the raw token. */
export type PanelMember = Omit<MemberSummary, "cardToken"> & { cardUrl: string | null };

export function toPanelMember(summary: MemberSummary): PanelMember {
  const { cardToken, ...rest } = summary;
  const base = tryAppBaseUrl();
  return { ...rest, cardUrl: base ? `${base}/m/${cardToken}` : null };
}

export async function loadPanelMember(memberId: string): Promise<PanelMember | null> {
  const [{ data, error }, tiers] = await Promise.all([
    getAdminClient().rpc("get_member_summary", { p_member_id: memberId }),
    loadMemberTiers(),
  ]);
  if (error) throwDbError(error);
  const summary = parseMemberSummary(data, tiers);
  return summary ? toPanelMember(summary) : null;
}

/** PANEL_STAGING_TEST_HP, normalized; null when unset or invalid. */
export function stagingTestPhone(): string | null {
  const raw = process.env.PANEL_STAGING_TEST_HP;
  return raw ? normalizeMemberPhone(raw) : null;
}

/** A staging key may only write when every phone involved is the test phone. */
export function stagingBlocks(context: PanelContext, ...phones: (string | null | undefined)[]): boolean {
  if (context.key.scope !== "staging") return false;
  const testPhone = stagingTestPhone();
  return !testPhone || phones.some((phone) => phone !== testPhone);
}

/**
 * Loads the member a write targets and applies the staging rule.
 * Returns the member's phone, or the failure to send back.
 */
export async function guardMemberWrite(
  context: PanelContext,
  memberId: string
): Promise<{ phone: string } | { failure: PanelOutcome }> {
  const { data, error } = await getAdminClient()
    .from("members")
    .select("id, phone")
    .eq("id", memberId)
    .maybeSingle();
  if (error) throwDbError(error);
  if (!data) return { failure: panelFail("member_not_found", undefined, { target: memberId }) };
  if (stagingBlocks(context, data.phone)) {
    return {
      failure: panelFail("staging_write_forbidden", undefined, {
        target: memberId,
        details: { phone: maskPhoneTail(data.phone) },
      }),
    };
  }
  return { phone: data.phone };
}

/** A refused birth date. The reason travels in data, under the shared invalid_request code. */
export function birthDateFailure(rejection: BirthDateRejection, audit?: PanelAudit): PanelOutcome {
  return panelFail(
    "invalid_request",
    { reason: rejection.status, minAge: rejection.minAge },
    audit,
    { message: rejection.message }
  );
}

/** Profile-audit author: the cashier's actor id plus the cashier's name and role. */
export function panelAuthor(context: PanelContext) {
  return {
    p_changed_by: context.actorId,
    p_changed_by_email: `panel:${context.actor?.name ?? context.key.id}`,
    p_changed_by_role: `panel:${context.actor?.role ?? "unknown"}`,
  };
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function textValue(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export function numberValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> | null {
  const parsed = schema.safeParse(body ?? {});
  return parsed.success ? parsed.data : null;
}

export function claimList(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value
    .map(asRecord)
    .filter((row): row is Record<string, unknown> => row !== null)
    .map((row) => ({ milestone: numberValue(row.milestone), rewardName: textValue(row.reward_name) }));
}

/**
 * True when a claim or redemption row was written by this cashier within the
 * replay window. A row under the shared PANEL_ACTOR_ID also counts: the
 * previous deployment wrote it. The replay cache lives in one server instance, so a retry
 * that reaches another instance (or comes after a restart) sees the unique
 * rule instead of its first answer. A matching recent panel row is that first
 * answer, so the route returns it as success with replayed: true.
 */
export function isRecentPanelWrite(
  context: PanelContext,
  row: { by: string | null; at: string | null; serviceName: string | null; serviceId?: string | null },
  service: { serviceId?: string | null; serviceName?: string }
): boolean {
  if (!row.by || (row.by !== context.actorId && row.by !== context.panelId) || !row.at) return false;
  const age = Date.now() - Date.parse(row.at);
  if (!Number.isFinite(age) || age < 0 || age > PANEL_IDEMPOTENCY_TTL_MS) return false;
  const name = service.serviceName?.trim() ?? "";
  if (service.serviceId) {
    if ((row.serviceId ?? "").toLowerCase() !== service.serviceId.toLowerCase()) return false;
    // Without a name in the request, the database stored the catalog name.
    if (!name) return true;
  }
  return (row.serviceName ?? "") === name;
}
