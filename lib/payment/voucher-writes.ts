import "server-only";

import { getAdminClient } from "@/lib/supabase/admin";
import type { Voucher } from "@/lib/database.types";

/**
 * Returns every voucher of a paid order, in item order. The database issues
 * them in the transaction that completes the order; this call only fills in
 * any that are missing. Throws when the order is not paid.
 */
export async function issueOrderVouchers(orderId: string): Promise<Voucher[]> {
  const { data, error } = await getAdminClient().rpc("issue_order_vouchers", {
    p_order_id: orderId,
  });

  if (error) {
    console.error("Error issuing order vouchers:", error);
    throw new Error("Failed to create voucher in database", { cause: error });
  }

  return (data ?? []) as Voucher[];
}
