import type { Database, Order, OrderItem, Service, Voucher } from "@/lib/database.types";
import { sortOrderItems } from "@/lib/orderItems";

/**
 * Reads orders through their canonical relations: order_payments for gateway
 * data, discount_code_redemptions for the discount, order_items for what was
 * bought, and vouchers.source_order_item_id for the issued voucher.
 *
 * The in-memory order keeps its established field names, filled from those
 * relations. The deprecated copies stored on `orders` and `order_items` are
 * never selected.
 */

type Tables = Database["public"]["Tables"];
export type OrderPayment = Tables["order_payments"]["Row"];
type Redemption = Pick<
  Tables["discount_code_redemptions"]["Row"],
  "discount_code_id" | "code_snapshot" | "discount_snapshot_type" | "discount_snapshot_value"
>;

const ORDER_COLUMNS =
  "id, customer_id, customer_email, customer_name, customer_phone, payment_status, subtotal_amount, discount_amount, total_amount, created_at, payment_order_id, public_access_token, expired_at, archived_at, archived_by";
const ADMIN_ORDER_COLUMNS =
  "id, customer_id, customer_email, customer_name, customer_phone, payment_status, subtotal_amount, discount_amount, total_amount, created_at, payment_order_id, expired_at, archived_at, archived_by";
const ITEM_COLUMNS =
  "id, order_id, service_id, service_name, service_duration, promotion_id, promotion_name, original_unit_price, discount_amount, final_unit_price, recipient_name, recipient_email, recipient_phone, sender_message, delivery_method, send_to, sort_order, created_at";
const RELATIONS =
  "payment:order_payments(*), redemption:discount_code_redemptions(discount_code_id, code_snapshot, discount_snapshot_type, discount_snapshot_value)";

export const ORDER_ITEM_SELECT = `${ITEM_COLUMNS}, services(*), vouchers:vouchers!vouchers_source_order_item_id_fkey(*)`;
export const ORDER_SELECT = `${ORDER_COLUMNS}, ${RELATIONS}, order_items(${ORDER_ITEM_SELECT})`;
/** Same shape without the delivery capability, for admin screens. */
export const ADMIN_ORDER_SELECT = `${ADMIN_ORDER_COLUMNS}, ${RELATIONS}, order_items(${ORDER_ITEM_SELECT})`;

type One<T> = T | T[] | null | undefined;

export type RawOrderItem = Partial<OrderItem> & {
  id: string;
  services?: Service | null;
  vouchers?: One<Voucher>;
};

export type RawOrder = Partial<Order> & {
  id: string;
  payment?: One<OrderPayment>;
  redemption?: One<Redemption>;
  order_items?: RawOrderItem[] | null;
};

export type ShapedOrderItem = OrderItem & { services: Service; vouchers: Voucher | null };
export type ShapedOrder = Order & {
  payment: OrderPayment | null;
  services: Service | null;
  vouchers: (Voucher & { services: Service }) | null;
  order_items: ShapedOrderItem[];
};

function one<T>(value: One<T>): T | null {
  return (Array.isArray(value) ? value[0] : value) ?? null;
}

/** The service as it was sold: snapshot name and duration win over the catalog. */
export function soldService<S extends { name: string; duration?: number }>(
  service: S | null | undefined,
  snapshot: { service_name?: string | null; service_duration?: number | null }
): S | null {
  if (!service) return null;
  return {
    ...service,
    name: snapshot.service_name || service.name,
    ...(snapshot.service_duration ? { duration: snapshot.service_duration } : {}),
  };
}

export function shapeOrderItem(raw: RawOrderItem): ShapedOrderItem {
  const voucher = one(raw.vouchers);
  return {
    ...(raw as OrderItem),
    unit_price: raw.final_unit_price ?? raw.unit_price ?? 0,
    voucher_id: voucher?.id ?? null,
    services: soldService(raw.services, raw) as Service,
    vouchers: voucher,
  };
}

const LEGACY_METHOD: Record<string, Order["payment_method"]> = {
  CREDIT_CARD: "CREDIT_CARD",
  BANK_TRANSFER: "BANK_TRANSFER",
  INVOICE: "BANK_TRANSFER",
  COMPLIMENTARY: "BANK_TRANSFER",
};

export function shapeOrder(raw: RawOrder): ShapedOrder {
  const { payment: rawPayment, redemption: rawRedemption, order_items: rawItems, ...rest } = raw;
  const payment = one(rawPayment);
  const redemption = one(rawRedemption);
  const items = sortOrderItems((rawItems ?? []).map(shapeOrderItem));
  const first = items[0];
  const single = items.length === 1 ? first : undefined;
  const voucher = first?.vouchers ?? null;

  return {
    ...(rest as Order),
    payment,
    payment_method: LEGACY_METHOD[payment?.method_group ?? ""] ?? "E_WALLET",
    payment_provider: payment?.provider ?? rest.payment_provider ?? "scalev",
    payment_type: payment?.method_code ?? null,
    payment_transaction_id: payment?.provider_transaction_id ?? null,
    payment_transaction_time: payment?.paid_at ?? payment?.last_event_at ?? null,
    payment_link: payment?.payment_url ?? null,
    payment_provider_event_at: payment?.last_event_at ?? null,
    payment_state_version: payment?.state_version ?? 0,
    scalev_order_pk: payment?.provider_order_id ?? null,
    scalev_order_id: payment?.provider_order_number ?? null,
    scalev_pg_reference_id: payment?.provider_transaction_id ?? null,
    scalev_payment_method: payment?.method_code ?? null,
    scalev_sub_payment_method: payment?.sub_method_code ?? null,
    scalev_store_unique_id: payment?.provider_store_id ?? null,
    scalev_raw_status: payment?.provider_status ?? null,
    scalev_raw_payment_status: payment?.provider_payment_status ?? null,
    scalev_last_checked_at: payment?.last_checked_at ?? null,
    discount_code_id: redemption?.discount_code_id ?? null,
    discount_code: redemption?.code_snapshot ?? null,
    discount_type_snapshot: redemption?.discount_snapshot_type ?? null,
    discount_value_snapshot: redemption?.discount_snapshot_value ?? null,
    service_id: single?.service_id ?? null,
    recipient_name: single?.recipient_name ?? null,
    recipient_email: single?.recipient_email ?? null,
    recipient_phone: single?.recipient_phone ?? null,
    sender_message: single?.sender_message ?? null,
    delivery_method: single?.delivery_method ?? null,
    send_to: single?.send_to ?? null,
    voucher_id: voucher?.id ?? null,
    services: single?.services ?? null,
    vouchers: voucher && first ? { ...voucher, services: first.services } : null,
    order_items: items,
  };
}
