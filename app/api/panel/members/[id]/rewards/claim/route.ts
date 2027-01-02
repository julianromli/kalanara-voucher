import { z } from "zod";
import { getAdminClient } from "@/lib/supabase/admin";
import {
  asRecord,
  guardMemberWrite,
  isRecentPanelWrite,
  loadPanelMember,
  panelIdSchema,
  panelOptionalServiceIdSchema,
  panelServiceNameSchema,
  parseBody,
  textValue,
} from "@/lib/panel/members";
import { panelFail, panelOk, panelRoute, throwDbError } from "@/lib/panel/route";
import type { PanelErrorCode } from "@/lib/panel/errors";

const bodySchema = z.object({
  milestone: z.union([z.literal(5), z.literal(10), z.literal(15), z.literal(20), z.literal(25), z.literal(30)]),
  // The reward name the cashier saw; a renamed reward is refused (reward_changed).
  expectedName: z.string().trim().min(1).max(40),
  // serviceId wins; serviceName alone still works, and with both it is the stored label.
  serviceId: panelOptionalServiceIdSchema,
  serviceName: panelServiceNameSchema.optional(),
});

const FAILURES: Record<string, PanelErrorCode> = {
  invalid_service: "invalid_service",
  not_reached: "reward_not_reached",
  not_configured: "reward_not_configured",
  reward_changed: "reward_changed",
  already_claimed: "reward_already_claimed",
};

export const POST = panelRoute({ action: "panel.reward_claim", write: true }, async (context) => {
  const id = panelIdSchema.safeParse(context.params.id);
  const input = parseBody(bodySchema, context.body);
  if (!id.success || !input) return panelFail("invalid_request");

  const guard = await guardMemberWrite(context, id.data);
  if ("failure" in guard) return guard.failure;
  const audit = { target: id.data, details: { milestone: input.milestone } };

  const { data, error } = await getAdminClient().rpc("member_claim_reward_for_service", {
    p_member_id: id.data,
    p_milestone: input.milestone,
    p_service_id: input.serviceId ?? null,
    p_service_name: input.serviceName ?? null,
    p_admin_id: context.actorId,
    p_expected_name: input.expectedName,
  });
  if (error) throwDbError(error);
  const result = asRecord(data);
  const status = textValue(result?.status) ?? "";

  if (status === "already_claimed") {
    const { data: existing, error: lookupError } = await getAdminClient()
      .from("member_reward_claims")
      .select("id, reward_name, service_id, service_name, claimed_by, claimed_at")
      .eq("member_id", id.data)
      .eq("milestone", input.milestone)
      .order("claimed_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (lookupError) throwDbError(lookupError);
    if (
      existing &&
      existing.reward_name === input.expectedName &&
      isRecentPanelWrite(
        context,
        { by: existing.claimed_by, at: existing.claimed_at, serviceName: existing.service_name, serviceId: existing.service_id },
        input
      )
    ) {
      const member = await loadPanelMember(id.data);
      return panelOk(
        { claimId: existing.id, rewardName: existing.reward_name, replayed: true, member },
        { ...audit, details: { ...audit.details, claimId: existing.id, replayed: true } }
      );
    }
  }

  if (FAILURES[status]) {
    const rewardName = textValue(result?.reward_name);
    return panelFail(FAILURES[status], rewardName ? { rewardName } : undefined, audit);
  }
  if (status !== "ok") throwDbError({ code: `status:${status}` });

  const member = await loadPanelMember(id.data);
  return panelOk(
    { claimId: textValue(result?.claim_id), rewardName: textValue(result?.reward_name), replayed: false, member },
    { ...audit, details: { ...audit.details, claimId: result?.claim_id } }
  );
});
