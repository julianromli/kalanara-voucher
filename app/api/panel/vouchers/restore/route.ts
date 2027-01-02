import { getAdminClient } from "@/lib/supabase/admin";
import { parseBody } from "@/lib/panel/members";
import { panelFail, panelOk, panelRoute, throwDbError } from "@/lib/panel/route";
import {
  callVoucherRpc,
  loadSessionName,
  revalidateVoucherPages,
  sessionFields,
  voucherReceiptSchema,
} from "@/lib/panel/vouchers";

// The receipt was cancelled: its session can be used again. Only the
// redemption made by that receipt is undone; one made in the voucher admin or
// by another receipt is left alone. restore_voucher records source 'panel'.
export const POST = panelRoute({ action: "panel.voucher_restore", write: true }, async (context) => {
  const input = parseBody(voucherReceiptSchema, context.body);
  if (!input) return panelFail("invalid_request");
  const { code, receiptKey, redeemedAt } = input;
  const audit = { target: code, details: { receiptKey } };
  if (context.key.scope === "staging") return panelFail("staging_write_forbidden", undefined, audit);

  const result = await callVoucherRpc(
    getAdminClient().rpc("restore_voucher", {
      p_code: code,
      p_actor_id: context.actorId,
      p_redeemed_at: redeemedAt,
      p_receipt_key: receiptKey,
    })
  );

  switch (result.status) {
    case "ok": {
      revalidateVoucherPages();
      const fields = sessionFields(result);
      const sessionName = fields.sessionId ? await loadSessionName(fields.sessionId) : null;
      return panelOk({ code, replayed: false, ...fields, sessionName }, audit);
    }
    case "replayed":
      return panelOk({ code, replayed: true, ...sessionFields(result) }, audit);
    case "not_found":
      return panelFail("voucher_not_found", undefined, audit);
    case "mismatch":
      return panelFail("voucher_redemption_mismatch", { redeemedAt: result.redeemed_at ?? null }, audit);
    default:
      return throwDbError({ code: "unexpected_restore_status" });
  }
});
