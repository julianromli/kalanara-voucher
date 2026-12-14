import { z } from "zod";
import { getAdminClient } from "@/lib/supabase/admin";
import {
  guardMemberWrite,
  panelReasonSchema,
  parseBody,
  RECEIPT_KEY_PATTERN,
} from "@/lib/panel/members";
import { panelFail, panelOk, panelRoute, throwDbError } from "@/lib/panel/route";
import { voidPanelStamp, type StampVoidResult } from "@/lib/panel/voids";

const bodySchema = z.object({
  receiptKey: z.string().regex(RECEIPT_KEY_PATTERN),
  reason: panelReasonSchema.optional(),
  confirmClaimed: z.boolean().optional(),
});

// Cancelled receipt (batal nota): void every stamp it gave, newest first.
// Inside 5 minutes any cashier may do it; after that it is an admin
// correction with a reason. Stamps already voided count as done, so a retry
// after a partial failure finishes the job.
export const POST = panelRoute({ action: "panel.receipt_void", write: true }, async (context) => {
  const input = parseBody(bodySchema, context.body);
  if (!input) return panelFail("invalid_request");

  const { data: receipt, error } = await getAdminClient()
    .from("panel_stamp_receipts")
    .select("receipt_key, member_id, stamp_ids")
    .eq("receipt_key", input.receiptKey)
    .maybeSingle();
  if (error) throwDbError(error);
  if (!receipt) return panelFail("receipt_not_found", undefined, { target: input.receiptKey });

  const guard = await guardMemberWrite(context, receipt.member_id);
  if ("failure" in guard) return guard.failure;

  const stamps: Extract<StampVoidResult, { done: true }>[] = [];
  for (const stampId of [...receipt.stamp_ids].reverse()) {
    const result = await voidPanelStamp(context, stampId, {
      reason: input.reason ?? null,
      confirmClaimed: input.confirmClaimed === true,
    });
    if (!result.done) {
      return panelFail(
        result.code,
        { receiptKey: input.receiptKey, failedStampId: stampId, voided: stamps, ...(result.data as object | undefined) },
        { target: input.receiptKey, details: { memberId: receipt.member_id, voided: stamps.length } }
      );
    }
    stamps.push(result);
  }

  return panelOk(
    { receiptKey: input.receiptKey, memberId: receipt.member_id, stamps },
    { target: input.receiptKey, details: { memberId: receipt.member_id, voided: stamps.length } }
  );
});
