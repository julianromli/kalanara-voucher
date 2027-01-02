import { z } from "zod";
import { getAdminClient } from "@/lib/supabase/admin";
import {
  asRecord,
  guardMemberWrite,
  isRecentPanelWrite,
  loadPanelMember,
  numberValue,
  panelIdSchema,
  panelOptionalServiceIdSchema,
  panelServiceNameSchema,
  parseBody,
  textValue,
} from "@/lib/panel/members";
import { panelFail, panelOk, panelRoute, throwDbError } from "@/lib/panel/route";

const bodySchema = z.object({
  serviceId: panelOptionalServiceIdSchema,
  serviceName: panelServiceNameSchema.optional(),
});

// Birthday discount: once per birthday year, inside the birthday window.
export const POST = panelRoute({ action: "panel.birthday_redeem", write: true }, async (context) => {
  const id = panelIdSchema.safeParse(context.params.id);
  const input = parseBody(bodySchema, context.body);
  if (!id.success || !input) return panelFail("invalid_request");

  const guard = await guardMemberWrite(context, id.data);
  if ("failure" in guard) return guard.failure;
  const audit = { target: id.data };

  const { data, error } = await getAdminClient().rpc("member_redeem_birthday_for_service", {
    p_member_id: id.data,
    p_service_id: input.serviceId ?? null,
    p_service_name: input.serviceName ?? null,
    p_admin_id: context.actorId,
  });
  if (error) throwDbError(error);
  const result = asRecord(data);
  const status = textValue(result?.status);

  if (status === "invalid_service") return panelFail("invalid_service", undefined, audit);
  if (status === "not_in_window") return panelFail("birthday_not_in_window", undefined, audit);
  if (status === "already_redeemed") {
    const { data: existing, error: lookupError } = await getAdminClient()
      .from("member_birthday_redemptions")
      .select("id, birthday_year, service_id, service_name, redeemed_by, redeemed_at")
      .eq("member_id", id.data)
      .order("redeemed_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (lookupError) throwDbError(lookupError);
    if (
      existing &&
      isRecentPanelWrite(
        context,
        { by: existing.redeemed_by, at: existing.redeemed_at, serviceName: existing.service_name, serviceId: existing.service_id },
        input
      )
    ) {
      const member = await loadPanelMember(id.data);
      return panelOk(
        { redemptionId: existing.id, birthdayYear: existing.birthday_year, replayed: true, member },
        { ...audit, details: { replayed: true } }
      );
    }
    return panelFail("birthday_already_redeemed", undefined, audit);
  }
  if (status !== "ok") throwDbError({ code: `status:${status}` });

  const member = await loadPanelMember(id.data);
  return panelOk(
    {
      redemptionId: textValue(result?.redemption_id),
      birthdayYear: numberValue(result?.birthday_year),
      replayed: false,
      member,
    },
    audit
  );
});
