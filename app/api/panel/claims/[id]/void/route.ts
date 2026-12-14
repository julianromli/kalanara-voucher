import { z } from "zod";
import { getAdminClient } from "@/lib/supabase/admin";
import {
  asRecord,
  guardMemberWrite,
  loadPanelMember,
  panelIdSchema,
  parseBody,
  textValue,
} from "@/lib/panel/members";
import { panelFail, panelOk, panelRoute, throwDbError } from "@/lib/panel/route";

const bodySchema = z.object({});

// Admin only, inside 5 minutes. The voucher has no claim correction, so an
// older claim is refused with claim_void_window_passed.
export const POST = panelRoute({ action: "panel.claim_void", write: true }, async (context) => {
  const id = panelIdSchema.safeParse(context.params.id);
  if (!id.success || !parseBody(bodySchema, context.body)) return panelFail("invalid_request");
  if (!context.actor?.isAdmin) return panelFail("admin_required", undefined, { target: id.data });

  const supabase = getAdminClient();
  const { data: claim, error } = await supabase
    .from("member_reward_claims")
    .select("id, member_id")
    .eq("id", id.data)
    .maybeSingle();
  if (error) throwDbError(error);
  if (!claim) return panelFail("claim_not_found", undefined, { target: id.data });

  const guard = await guardMemberWrite(context, claim.member_id);
  if ("failure" in guard) return guard.failure;
  const audit = { target: id.data, details: { memberId: claim.member_id } };

  const { data, error: voidError } = await supabase.rpc("member_void_claim", {
    p_claim_id: id.data,
    p_admin_id: context.actorId,
  });
  if (voidError) throwDbError(voidError);
  const status = textValue(asRecord(data)?.status);

  if (status === "not_found") return panelFail("claim_not_found", undefined, audit);
  if (status === "too_late") return panelFail("claim_void_window_passed", undefined, audit);
  if (status !== "ok") throwDbError({ code: `status:${status}` });

  const member = await loadPanelMember(claim.member_id);
  return panelOk({ claimId: id.data, member }, audit);
});
