import { getAdminClient } from "@/lib/supabase/admin";
import { parseBody } from "@/lib/panel/members";
import { panelFail, panelOk, panelRoute, throwDbError } from "@/lib/panel/route";
import {
  callVoucherRpc,
  isAcceptableRedeemTime,
  revalidateVoucherPages,
  sessionFields,
  voucherRedeemSchema,
} from "@/lib/panel/vouchers";

// A paid receipt used this voucher: redeem one session, once per receipt.
// redeem_voucher locks the voucher, so two cashiers cannot both redeem the
// same session.
export const POST = panelRoute({ action: "panel.voucher_redeem", write: true }, async (context) => {
  const input = parseBody(voucherRedeemSchema, context.body);
  if (!input || !isAcceptableRedeemTime(input.redeemedAt)) return panelFail("invalid_request");
  const { code, receiptKey, redeemedAt } = input;
  const sessionId = input.sessionId?.toLowerCase() ?? null;
  const audit = { target: code, details: { receiptKey, ...(sessionId ? { sessionId } : {}) } };
  // There is no test voucher, so a staging key never touches one.
  if (context.key.scope === "staging") return panelFail("staging_write_forbidden", undefined, audit);

  const result = await callVoucherRpc(
    getAdminClient().rpc("redeem_voucher", {
      p_code: code,
      p_actor_id: context.actorId,
      p_source: "panel",
      p_redeemed_at: redeemedAt,
      p_receipt_key: receiptKey,
      p_session_id: sessionId,
    })
  );

  switch (result.status) {
    case "ok":
      revalidateVoucherPages();
      return panelOk({ code, redeemedAt, replayed: false, ...sessionFields(result) }, audit);
    case "replayed": {
      const fields = sessionFields(result);
      // One receipt covers one session of a voucher. Answering success for
      // another session would leave that session unredeemed.
      if (sessionId && fields.sessionId !== sessionId) {
        return panelFail("receipt_conflict", { sessionId: fields.sessionId }, audit, {
          message: "Nota ini sudah memakai sesi lain dari voucher ini.",
        });
      }
      return panelOk(
        { code, redeemedAt: new Date(String(result.redeemed_at)).toISOString(), replayed: true, ...fields },
        audit
      );
    }
    case "not_found":
      return panelFail("voucher_not_found", undefined, audit);
    case "session_not_found":
      return panelFail("invalid_request", { reason: "session_not_found" }, audit, {
        message: "Sesi ini tidak ada di voucher tersebut.",
      });
    case "already_redeemed":
      return panelFail("voucher_already_redeemed", { redeemedAt: result.redeemed_at ?? null }, audit);
    case "voided":
      // Existing panels know only voucher_expired for an unusable voucher.
      return panelFail("voucher_expired", { voided: true }, audit, { message: "Voucher sudah dibatalkan." });
    case "expired":
      return panelFail("voucher_expired", undefined, audit);
    default:
      return throwDbError({ code: "unexpected_redeem_status" });
  }
});
