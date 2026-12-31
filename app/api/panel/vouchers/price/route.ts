import { z } from "zod";
import { VOUCHER_CODE_PATTERN } from "@/lib/payment/voucher-code";
import { parseBody } from "@/lib/panel/members";
import { panelFail, panelOk, panelRoute } from "@/lib/panel/route";
import { loadVoucherPaidAmount } from "@/lib/panel/vouchers";

const bodySchema = z.object({
  code: z
    .string()
    .trim()
    .transform((value) => value.toUpperCase())
    .pipe(z.string().regex(VOUCHER_CODE_PATTERN)),
});

// What the buyer really paid for this voucher, so the receipt can show that
// price instead of the list price printed on the voucher. Read only.
export const POST = panelRoute({ action: "panel.voucher_price", write: false }, async ({ body }) => {
  const input = parseBody(bodySchema, body);
  if (!input) return panelFail("invalid_request");
  const price = await loadVoucherPaidAmount(input.code);
  if (!price) return panelFail("voucher_not_found", undefined, { target: input.code });
  return panelOk({ code: input.code, ...price }, { target: input.code });
});
