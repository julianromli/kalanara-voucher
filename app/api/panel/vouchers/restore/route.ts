import { getAdminClient } from "@/lib/supabase/admin";
import { parseBody } from "@/lib/panel/members";
import { panelFail, panelOk, panelRoute, throwDbError } from "@/lib/panel/route";
import { loadVoucherState, revalidateVoucherPages, voucherReceiptSchema } from "@/lib/panel/vouchers";

// The receipt was cancelled: the voucher can be used again. Only the
// redemption made by that receipt (same redeemedAt) is undone; one made in the
// voucher admin or by another receipt is left alone.
export const POST = panelRoute({ action: "panel.voucher_restore", write: true }, async (context) => {
  const input = parseBody(voucherReceiptSchema, context.body);
  if (!input) return panelFail("invalid_request");
  const { code, receiptKey, redeemedAt } = input;
  const audit = { target: code, details: { receiptKey } };
  if (context.key.scope === "staging") return panelFail("staging_write_forbidden", undefined, audit);

  const { data, error } = await getAdminClient()
    .from("vouchers")
    .update({ is_redeemed: false, redeemed_at: null })
    .eq("code", code)
    .eq("is_redeemed", true)
    .eq("redeemed_at", redeemedAt)
    .select("id")
    .maybeSingle();
  if (error) throwDbError(error);
  if (data) {
    revalidateVoucherPages();
    return panelOk({ code, replayed: false }, audit);
  }

  const voucher = await loadVoucherState(code);
  if (!voucher) return panelFail("voucher_not_found", undefined, audit);
  if (!voucher.is_redeemed) return panelOk({ code, replayed: true }, audit);
  return panelFail("voucher_redemption_mismatch", { redeemedAt: voucher.redeemed_at }, audit);
});
