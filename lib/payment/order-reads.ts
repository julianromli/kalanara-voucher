import "server-only";

import { getAdminClient } from "@/lib/supabase/admin";
import type { OrderItemWithService, OrderWithService } from "@/lib/database.types";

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
  ["scalev_order_pk", "scalevOrderPk"],
  ["scalev_pg_reference_id", "pgReferenceId"],
  ["scalev_order_id", "scalevOrderId"],
] as const;

/**
 * Finds the local order a Scalev webhook refers to, in one query. When the
 * references match different orders, the Scalev order pk wins, then the
 * payment-gateway reference, then the Scalev order id.
 */
export async function findOrderByScalevReferences(
  references: ScalevOrderReferences
): Promise<OrderWithService | null> {
  const lookups = SCALEV_REFERENCE_COLUMNS.flatMap(([column, key]) => {
    const value = references[key]?.trim();
    return value ? [{ column, value }] : [];
  });
  if (lookups.length === 0) {
    return null;
  }

  const { data, error } = await getAdminClient()
    .from("orders")
    .select("*, services(*)")
    .or(lookups.map(({ column, value }) => `${column}.eq.${quoteFilterValue(value)}`).join(","))
    .limit(10);

  if (error) {
    console.error("Error fetching order by Scalev references:", error);
    return null;
  }

  const orders = (data ?? []) as OrderWithService[];
  for (const { column, value } of lookups) {
    const match = orders.find((order) => order[column] === value);
    if (match) {
      return match;
    }
  }
  return null;
}

export async function getOrderItemsByOrderId(
  orderId: string
): Promise<OrderItemWithService[]> {
  const { data, error } = await getAdminClient()
    .from("order_items")
    .select("*, services(*), vouchers:vouchers!order_items_voucher_id_fkey(*)")
    .eq("order_id", orderId)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  // Throw rather than return []: an empty list means a legacy single-voucher
  // order, and fulfilment must not take that path because a read failed.
  if (error) {
    throw new Error("Failed to fetch order items", { cause: error });
  }

  return (data as OrderItemWithService[] | null) ?? [];
}
