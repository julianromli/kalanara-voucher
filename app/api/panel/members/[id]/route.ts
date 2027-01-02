import { z } from "zod";
import { isRealBirthDate } from "@/lib/membership/birth-date";
import { birthDateRejection, checkMemberAge } from "@/lib/membership/settings-data";
import { normalizeMemberPhone } from "@/lib/membership/phone";
import { getAdminClient } from "@/lib/supabase/admin";
import {
  asRecord,
  birthDateFailure,
  guardMemberWrite,
  loadPanelMember,
  panelAuthor,
  panelIdSchema,
  panelNameSchema,
  parseBody,
  stagingBlocks,
  textValue,
} from "@/lib/panel/members";
import { maskPhoneTail, panelFail, panelOk, panelRoute, throwDbError } from "@/lib/panel/route";

const RECEIPT_LIMIT = 100;

// Member card: summary (stamps, claims, birthday) plus the receipts that
// stamped it through the panel.
export const GET = panelRoute({ action: "panel.member_detail", write: false }, async ({ params }) => {
  const id = panelIdSchema.safeParse(params.id);
  if (!id.success) return panelFail("invalid_request");

  const member = await loadPanelMember(id.data);
  if (!member) return panelFail("member_not_found", undefined, { target: id.data });

  const { data, error } = await getAdminClient().rpc("list_panel_receipts", {
    p_member_id: id.data,
    p_limit: RECEIPT_LIMIT,
  });
  if (error) throwDbError(error);

  return panelOk({
    member,
    receipts: (data ?? []).map((row) => ({
      receiptKey: row.receipt_key,
      stampIds: row.stamp_ids,
      createdAt: row.created_at,
    })),
  }, { target: id.data });
});

const updateSchema = z.object({
  name: panelNameSchema,
  phone: z.string().max(40),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  waConsent: z.boolean(),
});

// Edit name, phone, birth date or WA consent. Logged in member_profile_audit
// as panel:<cashier name> / panel:<role>.
export const PATCH = panelRoute({ action: "panel.member_update", write: true }, async (context) => {
  const id = panelIdSchema.safeParse(context.params.id);
  const input = parseBody(updateSchema, context.body);
  if (!id.success || !input || !isRealBirthDate(input.birthDate)) return panelFail("invalid_request");
  const phone = normalizeMemberPhone(input.phone);
  if (!phone) return panelFail("invalid_phone");

  const guard = await guardMemberWrite(context, id.data);
  if ("failure" in guard) return guard.failure;
  const audit = { target: id.data, details: { phone: maskPhoneTail(phone) } };
  if (stagingBlocks(context, phone)) return panelFail("staging_write_forbidden", undefined, audit);

  const tooYoung = await checkMemberAge(input.birthDate, id.data);
  if (tooYoung) return birthDateFailure(tooYoung, audit);

  const { data, error } = await getAdminClient().rpc("member_update_profile", {
    p_member_id: id.data,
    p_name: input.name,
    p_phone: phone,
    p_birth_date: input.birthDate,
    p_wa_consent: input.waConsent,
    ...panelAuthor(context),
  });
  if (error) {
    const rejected = await birthDateRejection(error);
    if (rejected) return birthDateFailure(rejected, audit);
    throwDbError(error);
  }
  const result = asRecord(data);
  const status = textValue(result?.status);

  if (status === "not_found") return panelFail("member_not_found", undefined, audit);
  if (status === "duplicate") return panelFail("phone_taken", undefined, audit);
  if (status !== "ok" && status !== "unchanged") throwDbError({ code: `status:${status}` });

  const member = await loadPanelMember(id.data);
  return panelOk(
    { status, fields: Array.isArray(result?.fields) ? result.fields : [], member },
    { ...audit, details: { ...audit.details, fields: result?.fields } }
  );
});
