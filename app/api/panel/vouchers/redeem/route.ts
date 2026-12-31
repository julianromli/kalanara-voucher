import { getAdminClient } from "@/lib/supabase/admin";
import { parseBody } from "@/lib/panel/members";
import { panelFail, panelOk, panelRoute, throwDbError } from "@/lib/panel/route";
import {
  isAcceptableRedeemTime,
  isSameInstant,
  loadVoucherState,
  revalidateVoucherPages,
  voucherReceiptSchema,
} from "@/lib/panel/vouchers";

// A paid receipt used this voucher: mark it redeemed, once. The update itself
// carries the conditions, so two cashiers cannot both redeem the same code.
export const POST = panelRoute({ action: "panel.voucher_redeem", write: true }, async (context) => {
  const input = parseBody(voucherReceiptSchema, context.body);
  if (!input || !isAcceptableRedeemTime(input.redeemedAt)) return panelFail("invalid_request");
  const { code, receiptKey, redeemedAt } = input;
  const audit = { target: code, details: { receiptKey } };
  // There is no test voucher, so a staging key never touches one.
  if (context.key.scope === "staging") return panelFail("staging_write_forbidden", undefined, audit);

  const { data, error } = await getAdminClient()
    .from("vouchers")
    .update({ is_redeemed: true, redeemed_at: redeemedAt })
    .eq("code", code)
    .eq("is_redeemed", false)
    .gte("expiry_date", redeemedAt)
    .select("id")
    .maybeSingle();
  if (error) throwDbError(error);
  if (data) {
    revalidateVoucherPages();
    return panelOk({ code, redeemedAt, replayed: false }, audit);
  }

  const voucher = await loadVoucherState(code);
  if (!voucher) return panelFail("voucher_not_found", undefined, audit);
  if (voucher.is_redeemed) {
    return isSameInstant(voucher.redeemed_at, redeemedAt)
      ? panelOk({ code, redeemedAt, replayed: true }, audit)
      : panelFail("voucher_already_redeemed", { redeemedAt: voucher.redeemed_at }, audit);
  }
  return panelFail("voucher_expired", undefined, audit);
});
