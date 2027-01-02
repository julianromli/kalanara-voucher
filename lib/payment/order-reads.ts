import "server-only";

import { getAdminClient } from "@/lib/supabase/admin";
import {
  ORDER_ITEM_SELECT,
  ORDER_SELECT,
  shapeOrder,
  shapeOrderItem,
  type RawOrder,
  type RawOrderItem,
  type ShapedOrder,
  type ShapedOrderItem,
} from "@/lib/payment/order-shape";

export interface ScalevOrderReferences {
  scalevOrderPk?: string | null;
  pgReferenceId?: string | null;
  scalevOrderId?: string | null;
}

// Matches PostgREST's quoted-value syntax inside or=(...): wrap in double
// quotes and backslash-escape backslashes and quotes.
function quoteFilterValue(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

const SCALEV_REFERENCE_COLUMNS = [
  ["provider_order_id", "scalevOrderPk"],
  ["provider_transaction_id", "pgReferenceId"],
  ["provider_order_number", "scalevOrderId"],
] as const;

/**
 * Finds the stored order a Scalev webhook refers to, in one query on
 * order_payments. When the references match different orders, the Scalev
 * order pk wins, then the payment-gateway reference, then the Scalev order id.
 */
export async function findOrderByScalevReferences(
  references: ScalevOrderReferences
): Promise<ShapedOrder | null> {
  const lookups = SCALEV_REFERENCE_COLUMNS.flatMap(([column, key]) => {
    const value = references[key]?.trim();
    return value ? [{ column, value }] : [];
  });
  if (lookups.length === 0) {
    return null;
  }

  const { data, error } = await getAdminClient()
    .from("order_payments")
    .select(
      `provider_order_id, provider_transaction_id, provider_order_number, order:orders(${ORDER_SELECT})`
    )
    // provider_transaction_id also holds references of retired providers.
    .eq("provider", "scalev")
    .or(lookups.map(({ column, value }) => `${column}.eq.${quoteFilterValue(value)}`).join(","))
    .limit(10);

  if (error) {
    console.error("Error fetching order by Scalev references:", error);
    return null;
  }

  const payments = (data ?? []) as unknown as Array<
    Record<(typeof SCALEV_REFERENCE_COLUMNS)[number][0], string | null> & {
      order: RawOrder | null;
    }
  >;
  for (const { column, value } of lookups) {
    const match = payments.find((payment) => payment[column] === value);
    if (match?.order) {
      return shapeOrder(match.order);
    }
  }
  return null;
}

export async function getOrderItemsByOrderId(
  orderId: string
): Promise<ShapedOrderItem[]> {
  const { data, error } = await getAdminClient()
    .from("order_items")
    .select(ORDER_ITEM_SELECT)
    .eq("order_id", orderId)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  // Throw rather than return []: a failed read is not an order without items.
  if (error) {
    throw new Error("Failed to fetch order items", { cause: error });
  }

  return ((data ?? []) as unknown as RawOrderItem[]).map(shapeOrderItem);
}
