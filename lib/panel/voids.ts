import "server-only";

import { getAdminClient } from "@/lib/supabase/admin";
import { asRecord, claimList, panelAuthor, textValue } from "@/lib/panel/members";
import { throwDbError, type PanelContext } from "@/lib/panel/route";
import type { PanelErrorCode } from "@/lib/panel/errors";

export type StampVoidResult =
  | { done: true; stampId: string; status: "ok" | "already_voided"; via: "void" | "correction" }
  | { done: false; stampId: string; code: PanelErrorCode; data?: unknown };

/**
 * Void one stamp the way the voucher admin does:
 *   inside 5 minutes  -> member_void_stamp
 *   after 5 minutes,
 *   or a claimed reward
 *   depends on it     -> member_correct_void_stamp, admin only, reason required,
 *                        confirmClaimed to keep claimed rewards
 */
export async function voidPanelStamp(
  context: PanelContext,
  stampId: string,
  input: { reason: string | null; confirmClaimed: boolean }
): Promise<StampVoidResult> {
  const supabase = getAdminClient();
  const { data, error } = await supabase.rpc("member_void_stamp", {
    p_stamp_id: stampId,
    p_admin_id: context.actorId,
  });
  if (error) throwDbError(error);
  const status = textValue(asRecord(data)?.status);

  if (status === "ok") return { done: true, stampId, status: "ok", via: "void" };
  if (status === "already_voided") return { done: true, stampId, status: "already_voided", via: "void" };
  if (status === "not_found") return { done: false, stampId, code: "stamp_not_found" };
  if (status !== "too_late" && status !== "reward_claimed") throwDbError({ code: `status:${status}` });

  if (!context.actor?.isAdmin) return { done: false, stampId, code: "admin_required" };
  if (!input.reason) return { done: false, stampId, code: "correction_reason_required" };

  const correction = await supabase.rpc("member_correct_void_stamp", {
    p_stamp_id: stampId,
    p_confirm_claimed: input.confirmClaimed,
    p_reason: input.reason,
    ...panelAuthor(context),
  });
  if (correction.error) throwDbError(correction.error);
  const body = asRecord(correction.data);
  const correctionStatus = textValue(body?.status);

  if (correctionStatus === "ok") return { done: true, stampId, status: "ok", via: "correction" };
  if (correctionStatus === "already_voided") {
    return { done: true, stampId, status: "already_voided", via: "correction" };
  }
  if (correctionStatus === "not_found") return { done: false, stampId, code: "stamp_not_found" };
  if (correctionStatus === "needs_confirm_claimed") {
    return {
      done: false,
      stampId,
      code: "needs_confirm_claimed",
      data: { claims: claimList(body?.claims) },
    };
  }
  throwDbError({ code: `status:${correctionStatus}` });
}
