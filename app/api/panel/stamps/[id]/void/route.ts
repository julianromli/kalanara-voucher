import { z } from "zod";
import { getAdminClient } from "@/lib/supabase/admin";
import {
  guardMemberWrite,
  loadPanelMember,
  panelIdSchema,
  panelReasonSchema,
  parseBody,
} from "@/lib/panel/members";
import { panelFail, panelOk, panelRoute, throwDbError } from "@/lib/panel/route";
import { voidPanelStamp } from "@/lib/panel/voids";

const bodySchema = z.object({
  reason: panelReasonSchema.optional(),
  confirmClaimed: z.boolean().optional(),
});

// Admin key only. Inside 5 minutes: plain void. After that: correction with a reason.
export const POST = panelRoute({ action: "panel.stamp_void", write: true }, async (context) => {
  const id = panelIdSchema.safeParse(context.params.id);
  const input = parseBody(bodySchema, context.body);
  if (!id.success || !input) return panelFail("invalid_request");
  if (!context.isAdmin) return panelFail("admin_required", undefined, { target: id.data });

  const { data: stamp, error } = await getAdminClient()
    .from("member_stamps")
    .select("id, member_id")
    .eq("id", id.data)
    .maybeSingle();
  if (error) throwDbError(error);
  if (!stamp) return panelFail("stamp_not_found", undefined, { target: id.data });

  const guard = await guardMemberWrite(context, stamp.member_id);
  if ("failure" in guard) return guard.failure;
  const audit = { target: id.data, details: { memberId: stamp.member_id } };

  const result = await voidPanelStamp(context, id.data, {
    reason: input.reason ?? null,
    confirmClaimed: input.confirmClaimed === true,
  });
  // A correction prompt (reason or confirmClaimed missing) is resent with the
  // same Idempotency-Key, so it is not replayed.
  if (!result.done) return panelFail(result.code, result.data, audit, { replayable: false });
  if (result.status === "already_voided") return panelFail("already_voided", undefined, audit);

  const member = await loadPanelMember(stamp.member_id);
  return panelOk(
    { stampId: id.data, via: result.via, member },
    { ...audit, details: { ...audit.details, via: result.via } }
  );
});
