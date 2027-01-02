import "server-only";

import { getAdminClient } from "@/lib/supabase/admin";
import {
  ORDER_SELECT,
  shapeOrder,
  type RawOrder,
  type ShapedOrder,
} from "@/lib/payment/order-shape";

/**
 * Compatibility read for server-to-server voucher delivery routes.
 * The durable capability must never be returned to browser code.
 */
export async function getPublicOrderDetailsWithItems(
  paymentOrderId: string,
  publicAccessToken: string
): Promise<ShapedOrder | null> {
  const { data, error } = await getAdminClient()
    .from("orders")
    .select(ORDER_SELECT)
    .eq("payment_order_id", paymentOrderId)
    .eq("public_access_token", publicAccessToken)
    .order("sort_order", { ascending: true, referencedTable: "order_items" })
    .order("created_at", { ascending: true, referencedTable: "order_items" })
    .maybeSingle();

  if (error) {
    throw new Error("Failed to fetch capability-bound order details", {
      cause: error,
    });
  }

  return data ? shapeOrder(data as unknown as RawOrder) : null;
}
