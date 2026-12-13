import "server-only";

import { revalidateTag } from "next/cache";
import { DASHBOARD_STATS_CACHE_TAG } from "@/lib/cache-tags";
import { getAdminClient } from "@/lib/supabase/admin";
import type {
  Database,
  Order,
  OrderItem,
  Voucher,
} from "@/lib/database.types";
import { updateOrderItemVoucherId, updateOrderVoucherId } from "@/lib/payment/order-writes";
import { calculateExpiryDate } from "@/lib/payment/voucher-expiry";
import { getVoucherDefaultExpirationDays } from "@/lib/payment/voucher-expiry-settings";
import {
  voucherFaceValue,
  voucherFaceValueFromOrder,
} from "@/lib/payment/voucher-face-value";
import { generateVoucherCode } from "@/lib/payment/voucher-code";

const CODE_INSERT_ATTEMPTS = 5;
// vouchers.code is declared `TEXT UNIQUE` (001_initial_schema.sql), which
// Postgres names vouchers_code_key.
const VOUCHER_CODE_CONSTRAINT = "vouchers_code_key";

/** Reads the configured voucher lifetime once, on first use, for every voucher of an order. */
export type VoucherExpiryLoader = () => Promise<string>;

export function createVoucherExpiryLoader(now: Date = new Date()): VoucherExpiryLoader {
  let expiryDate: Promise<string> | null = null;
  return () =>
    (expiryDate ??= getVoucherDefaultExpirationDays().then((days) =>
      calculateExpiryDate(now, days)
    ));
}

async function getVoucherBy(
  column: "id" | "source_order_id" | "source_order_item_id",
  value: string
): Promise<Voucher | null> {
  const { data, error } = await getAdminClient()
    .from("vouchers")
    .select("*")
    .eq(column, value)
    .maybeSingle();

  if (error) {
    console.error("Error fetching payment voucher:", error);
    return null;
  }

  return data as Voucher | null;
}

interface PostgrestErrorLike {
  code?: string;
  message?: string;
  details?: string;
}

function isUniqueViolation(error: PostgrestErrorLike): boolean {
  return error.code === "23505";
}

function isVoucherCodeCollision(error: PostgrestErrorLike): boolean {
  return [error.message, error.details].some(
    (text) =>
      typeof text === "string" &&
      (text.includes(VOUCHER_CODE_CONSTRAINT) || text.includes("(code)"))
  );
}

/**
 * Inserts a voucher with a fresh random code. A code collision retries with a
 * new code; a conflict on the voucher's source (another delivery of the same
 * payment got there first) returns the voucher that already exists.
 */
async function insertVoucher(
  voucherData: Omit<
    Database["public"]["Tables"]["vouchers"]["Insert"],
    "code"
  >
): Promise<Voucher | null> {
  const supabase = getAdminClient();

  for (let attempt = 0; attempt < CODE_INSERT_ATTEMPTS; attempt += 1) {
    const { data, error } = await supabase
      .from("vouchers")
      .insert({ ...voucherData, code: generateVoucherCode() })
      .select()
      .single();

    if (!error) {
      revalidateTag(DASHBOARD_STATS_CACHE_TAG, "max");
      return data as Voucher;
    }

    if (isUniqueViolation(error)) {
      if (isVoucherCodeCollision(error)) {
        continue;
      }
      if (voucherData.source_order_item_id) {
        return getVoucherBy("source_order_item_id", voucherData.source_order_item_id);
      }
      if (voucherData.source_order_id) {
        return getVoucherBy("source_order_id", voucherData.source_order_id);
      }
    }

    console.error("Error creating voucher:", error);
    return null;
  }

  console.error("Error creating voucher: no unused voucher code after retries");
  return null;
}

function assertCompletedOrder(order: Order): void {
  if (order.payment_status !== "COMPLETED") {
    throw new Error("Order is not eligible for voucher fulfillment");
  }
}

/**
 * Issues (or returns the already-issued) voucher for one item of a paid
 * order. The caller passes the order and item it just loaded.
 */
export async function createVoucherForPaidOrderItem(
  order: Order,
  item: OrderItem,
  loadExpiryDate: VoucherExpiryLoader = createVoucherExpiryLoader()
): Promise<Voucher | null> {
  assertCompletedOrder(order);
  if (item.order_id !== order.id) {
    throw new Error("Order item is not eligible for voucher fulfillment");
  }

  if (item.voucher_id) {
    return getVoucherBy("id", item.voucher_id);
  }

  const existingVoucher = await getVoucherBy("source_order_item_id", item.id);
  if (existingVoucher) {
    if (!(await updateOrderItemVoucherId(item.id, existingVoucher.id))) {
      throw new Error(
        `Failed to relink existing voucher ${existingVoucher.id} to order item ${item.id}`
      );
    }
    return existingVoucher;
  }

  const recipientEmail =
    item.send_to === "RECIPIENT"
      ? item.recipient_email ?? order.customer_email
      : order.customer_email;
  if (!recipientEmail) {
    throw new Error("Order missing effective email contact");
  }

  const voucher = await insertVoucher({
    source_order_id: null,
    source_order_item_id: item.id,
    service_id: item.service_id,
    recipient_name: item.recipient_name,
    recipient_email: recipientEmail,
    sender_name: order.customer_name,
    sender_message: item.sender_message,
    expiry_date: await loadExpiryDate(),
    amount: voucherFaceValue(item),
    is_redeemed: false,
  });

  if (
    voucher &&
    !(await updateOrderItemVoucherId(item.id, voucher.id))
  ) {
    throw new Error(
      `Failed to link voucher ${voucher.id} to order item ${item.id}`
    );
  }

  return voucher;
}

/** Issues (or returns the already-issued) voucher for a legacy single-voucher order. */
export async function createVoucherForPaidOrder(
  order: Order,
  loadExpiryDate: VoucherExpiryLoader = createVoucherExpiryLoader()
): Promise<Voucher | null> {
  assertCompletedOrder(order);

  if (order.voucher_id) {
    return getVoucherBy("id", order.voucher_id);
  }

  const existingVoucher = await getVoucherBy("source_order_id", order.id);
  if (existingVoucher) {
    if (!(await updateOrderVoucherId(order.id, existingVoucher.id))) {
      throw new Error(
        `Failed to relink existing voucher ${existingVoucher.id} to order ${order.id}`
      );
    }
    return existingVoucher;
  }

  const recipientEmail =
    order.send_to === "RECIPIENT"
      ? order.recipient_email ?? order.customer_email
      : order.customer_email;
  if (!order.service_id || !order.recipient_name || !recipientEmail) {
    throw new Error("Order is missing voucher fulfillment data");
  }

  const voucher = await insertVoucher({
    source_order_id: order.id,
    source_order_item_id: null,
    service_id: order.service_id,
    recipient_name: order.recipient_name,
    recipient_email: recipientEmail,
    sender_name: order.customer_name,
    sender_message: order.sender_message,
    expiry_date: await loadExpiryDate(),
    amount: voucherFaceValueFromOrder(order),
    is_redeemed: false,
  });

  if (voucher && !(await updateOrderVoucherId(order.id, voucher.id))) {
    throw new Error(`Failed to link voucher ${voucher.id} to order ${order.id}`);
  }

  return voucher;
}
