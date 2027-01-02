import "server-only";

import { getAdminClient } from "@/lib/supabase/admin";
import {
  ORDER_SELECT,
  shapeOrder,
  type RawOrder,
  type ShapedOrder,
} from "@/lib/payment/order-shape";

function throwOrderStatusReadError(cause: unknown): never {
  throw new Error("Failed to fetch order status.", { cause });
}

/** The order with its payment, discount, items and issued vouchers. */
export async function getOrderForStatusById(
  orderId: string
): Promise<ShapedOrder | null> {
  const { data, error } = await getAdminClient()
    .from("orders")
    .select(ORDER_SELECT)
    .eq("id", orderId)
    .maybeSingle();

  if (error) {
    throwOrderStatusReadError(error);
  }

  return data ? shapeOrder(data as unknown as RawOrder) : null;
}

export async function getOrderStatusDetailsWithItemsById(
  orderId: string
): Promise<ShapedOrder | null> {
  const { data, error } = await getAdminClient()
    .from("orders")
    .select(ORDER_SELECT)
    .eq("id", orderId)
    .order("sort_order", { ascending: true, referencedTable: "order_items" })
    .order("created_at", { ascending: true, referencedTable: "order_items" })
    .maybeSingle();

  if (error) {
    throwOrderStatusReadError(error);
  }

  return data ? shapeOrder(data as unknown as RawOrder) : null;
}
