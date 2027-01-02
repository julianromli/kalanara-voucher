import { z } from "zod";
import { isRealBirthDate } from "@/lib/membership/birth-date";
import { birthDateRejection, checkMemberAge } from "@/lib/membership/settings-data";
import { normalizeMemberPhone } from "@/lib/membership/phone";
import { getAdminClient } from "@/lib/supabase/admin";
import {
  birthDateFailure,
  loadPanelMember,
  panelNameSchema,
  parseBody,
  stagingBlocks,
} from "@/lib/panel/members";
import { maskPhoneTail, panelFail, panelOk, panelRoute, throwDbError } from "@/lib/panel/route";

const bodySchema = z.object({
  name: panelNameSchema,
  phone: z.string().max(40),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  waConsent: z.boolean(),
});

// Register a member at the cashier (source "cashier").
export const POST = panelRoute({ action: "panel.member_register", write: true }, async (context) => {
  const input = parseBody(bodySchema, context.body);
  if (!input || !isRealBirthDate(input.birthDate)) return panelFail("invalid_request");
  const phone = normalizeMemberPhone(input.phone);
  if (!phone) return panelFail("invalid_phone");
  const audit = { details: { phone: maskPhoneTail(phone) } };
  if (stagingBlocks(context, phone)) return panelFail("staging_write_forbidden", undefined, audit);

  const tooYoung = await checkMemberAge(input.birthDate);
  if (tooYoung) return birthDateFailure(tooYoung, audit);

  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from("members")
    .insert({
      name: input.name,
      phone,
      birth_date: input.birthDate,
      wa_consent: input.waConsent,
      wa_consent_at: input.waConsent ? new Date().toISOString() : null,
      source: "cashier",
      created_by: context.actorId,
    })
    .select("id")
    .single();

  if (error) {
    const rejected = await birthDateRejection(error);
    if (rejected) return birthDateFailure(rejected, audit);
    if (error.code !== "23505") throwDbError(error);
    const { data: existing, error: lookupError } = await supabase
      .from("members")
      .select("id")
      .eq("phone", phone)
      .maybeSingle();
    if (lookupError) throwDbError(lookupError);
    // Another unique column (member_code, card_token) collided: not the phone.
    if (!existing) throwDbError(error);
    return panelFail("member_exists", { memberId: existing.id }, { ...audit, target: existing.id });
  }

  const member = await loadPanelMember(data.id);
  return panelOk({ memberId: data.id, member }, { ...audit, target: data.id });
});
