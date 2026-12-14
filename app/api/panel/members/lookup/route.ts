import { z } from "zod";
import { normalizeMemberPhone } from "@/lib/membership/phone";
import { getAdminClient } from "@/lib/supabase/admin";
import { loadPanelMember, parseBody } from "@/lib/panel/members";
import { maskPhoneTail, panelFail, panelOk, panelRoute, throwDbError } from "@/lib/panel/route";

const bodySchema = z.object({ phone: z.string().max(40) });

// The cashier's "cek member": find a card by phone (08..., +62..., 62...).
export const POST = panelRoute({ action: "panel.member_lookup", write: false }, async ({ body }) => {
  const input = parseBody(bodySchema, body);
  if (!input) return panelFail("invalid_request");
  const phone = normalizeMemberPhone(input.phone);
  if (!phone) return panelFail("invalid_phone");

  const { data, error } = await getAdminClient()
    .from("members")
    .select("id")
    .eq("phone", phone)
    .maybeSingle();
  if (error) throwDbError(error);
  const audit = { details: { phone: maskPhoneTail(phone) } };
  if (!data) return panelOk({ found: false }, audit);

  const member = await loadPanelMember(data.id);
  if (!member) return panelOk({ found: false }, audit);
  return panelOk({ found: true, member }, { ...audit, target: data.id });
});
