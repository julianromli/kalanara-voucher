import { z } from "zod";
import { getAdminClient } from "@/lib/supabase/admin";
import {
  asRecord,
  guardMemberWrite,
  loadPanelMember,
  numberValue,
  panelIdSchema,
  panelServiceNameSchema,
  parseBody,
  textValue,
} from "@/lib/panel/members";
import { panelFail, panelOk, panelRoute, throwDbError } from "@/lib/panel/route";

const bodySchema = z.object({ serviceName: panelServiceNameSchema.optional() });

// Birthday discount: once per birthday year, inside the birthday window.
export const POST = panelRoute({ action: "panel.birthday_redeem", write: true }, async (context) => {
  const id = panelIdSchema.safeParse(context.params.id);
  const input = parseBody(bodySchema, context.body);
  if (!id.success || !input) return panelFail("invalid_request");

  const guard = await guardMemberWrite(context, id.data);
  if ("failure" in guard) return guard.failure;
  const audit = { target: id.data };

  const { data, error } = await getAdminClient().rpc("member_redeem_birthday", {
    p_member_id: id.data,
    p_service_name: input.serviceName ?? "",
    p_admin_id: context.actorId,
  });
  if (error) throwDbError(error);
  const result = asRecord(data);
  const status = textValue(result?.status);

  if (status === "not_in_window") return panelFail("birthday_not_in_window", undefined, audit);
  if (status === "already_redeemed") return panelFail("birthday_already_redeemed", undefined, audit);
  if (status !== "ok") throwDbError({ code: `status:${status}` });

  const member = await loadPanelMember(id.data);
  return panelOk(
    {
      redemptionId: textValue(result?.redemption_id),
      birthdayYear: numberValue(result?.birthday_year),
      member,
    },
    audit
  );
});
