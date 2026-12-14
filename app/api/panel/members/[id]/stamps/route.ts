import { z } from "zod";
import { getAdminClient } from "@/lib/supabase/admin";
import {
  asRecord,
  guardMemberWrite,
  loadPanelMember,
  numberValue,
  panelIdSchema,
  parseBody,
  RECEIPT_KEY_PATTERN,
  textValue,
} from "@/lib/panel/members";
import { panelFail, panelOk, panelRoute, throwDbError } from "@/lib/panel/route";

const bodySchema = z.object({
  serviceId: panelIdSchema,
  count: z.number().int().min(1).max(30),
  receiptKey: z.string().regex(RECEIPT_KEY_PATTERN),
});

// Stamps from a paid receipt: all of them in one transaction, once per
// receiptKey (a retry returns the first result with replayed: true).
export const POST = panelRoute({ action: "panel.stamp_receipt", write: true }, async (context) => {
  const id = panelIdSchema.safeParse(context.params.id);
  const input = parseBody(bodySchema, context.body);
  if (!id.success || !input) return panelFail("invalid_request");

  const guard = await guardMemberWrite(context, id.data);
  if ("failure" in guard) return guard.failure;
  const audit = { target: id.data, details: { receiptKey: input.receiptKey, count: input.count } };

  const { data, error } = await getAdminClient().rpc("panel_add_stamps", {
    p_member_id: id.data,
    p_service_id: input.serviceId,
    p_actor_id: context.actorId,
    p_count: input.count,
    p_receipt_key: input.receiptKey,
  });
  if (error) throwDbError(error);
  const result = asRecord(data);
  const status = textValue(result?.status);

  if (status === "invalid_service") return panelFail("invalid_service", undefined, audit);
  if (status === "receipt_conflict") return panelFail("receipt_conflict", undefined, audit);
  if (status === "not_found") return panelFail("member_not_found", undefined, audit);
  if (status === "invalid") return panelFail("invalid_request", undefined, audit);
  if (status !== "ok") throwDbError({ code: `status:${status}` });

  const stampIds = Array.isArray(result?.stamp_ids) ? result.stamp_ids : [];
  const member = await loadPanelMember(id.data);
  return panelOk(
    {
      receiptKey: input.receiptKey,
      requested: numberValue(result?.requested),
      added: numberValue(result?.added) ?? 0,
      capped: result?.capped === true,
      stampIds,
      count: numberValue(result?.count),
      tierBefore: numberValue(result?.tier_before),
      tierAfter: numberValue(result?.tier_after),
      openedRewards: Array.isArray(result?.opened_rewards) ? result.opened_rewards : [],
      resetOn: textValue(result?.reset_on),
      replayed: result?.replayed === true,
      member,
    },
    {
      ...audit,
      details: { ...audit.details, added: result?.added, capped: result?.capped, replayed: result?.replayed },
    }
  );
});
