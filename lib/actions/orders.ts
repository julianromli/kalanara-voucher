"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { DASHBOARD_STATS_CACHE_TAG } from "@/lib/cache-tags";
import { AdminPermission } from "@/lib/auth/admin-rbac";
import {
  logAdminAudit,
  requireAdminPermission,
} from "@/lib/auth/admin-rbac-server";
import {
  fetchBoundedAdminPage,
  normalizeAdminListParams,
  type AdminListParams,
  type AdminPage,
} from "@/lib/actions/admin-pagination";
import { getAdminClient } from "@/lib/supabase/admin";
import type {
  OrderUpdate,
  OrderWithVoucherItems,
  PaymentStatus,
} from "@/lib/database.types";

const ORDER_ADMIN_LIST_SELECT =
  "id, customer_email, customer_name, customer_phone, payment_status, payment_provider, total_amount, created_at, payment_order_id, payment_transaction_id, payment_type, payment_transaction_time, scalev_order_id, scalev_pg_reference_id, scalev_payment_method, vouchers:vouchers!orders_voucher_id_fkey(id, code, services(name, duration)), order_items(id, voucher_id, recipient_name, delivery_method, send_to, sort_order, created_at, unit_price, services(name), vouchers:vouchers!order_items_voucher_id_fkey(code))";
const ORDER_ADMIN_FILTERS = [
  "ALL",
  "PENDING",
  "COMPLETED",
  "FAILED",
  "REFUNDED",
] as const;

export interface DestructiveOrderActionResult {
  success: boolean;
  message: string;
  deletedOrderCount: number;
  deletedVoucherCount: number;
  deletedReviewCount: number;
  deletedWebhookEventCount: number;
}

interface HardDeleteOrdersRpcRow {
  success: boolean;
  message: string;
  deleted_order_count: number;
  deleted_voucher_count: number;
  deleted_review_count: number;
  deleted_webhook_event_count: number;
}

function revalidateOrderAdminData() {
  revalidateTag(DASHBOARD_STATS_CACHE_TAG, "max");
  revalidatePath("/admin/dashboard", "page");
  revalidatePath("/admin/purchases", "page");
}

function createDeleteFailureResult(message: string): DestructiveOrderActionResult {
  return {
    success: false,
    message,
    deletedOrderCount: 0,
    deletedVoucherCount: 0,
    deletedReviewCount: 0,
    deletedWebhookEventCount: 0,
  };
}

function normalizeHardDeleteResult(
  payload: HardDeleteOrdersRpcRow | null | undefined
): DestructiveOrderActionResult {
  if (!payload) {
    return createDeleteFailureResult("Penghapusan permanen tidak mengembalikan hasil.");
  }

  return {
    success: payload.success,
    message: payload.message,
    deletedOrderCount: payload.deleted_order_count,
    deletedVoucherCount: payload.deleted_voucher_count,
    deletedReviewCount: payload.deleted_review_count,
    deletedWebhookEventCount: payload.deleted_webhook_event_count,
  };
}

async function hardDeleteOrdersTransactional(
  orderIds?: readonly string[]
): Promise<DestructiveOrderActionResult> {
  const supabase = getAdminClient();
  const { data, error } = await supabase.rpc("hard_delete_orders", {
    order_ids: orderIds && orderIds.length > 0 ? [...orderIds] : null,
  });

  if (error) {
    console.error("Error hard deleting orders transactionally:", error);
    throw error;
  }

  const payload = Array.isArray(data) ? (data[0] ?? null) : null;

  const result = normalizeHardDeleteResult(payload);

  if (result.success) {
    revalidateOrderAdminData();
  }

  return result;
}

export async function getOrdersPage(
  params: AdminListParams,
): Promise<AdminPage<OrderWithVoucherItems>> {
  await requireAdminPermission(AdminPermission.ORDERS_VIEW);

  const normalized = normalizeAdminListParams(
    {
      page: String(params.page),
      query: params.query,
      filter: params.filter,
    },
    ORDER_ADMIN_FILTERS,
  );
  const supabase = getAdminClient();
  const source = normalized.query
    ? supabase.rpc("search_admin_orders", {
        search_query: normalized.query,
      })
    : supabase.from("orders");
  let request = source
    .select(ORDER_ADMIN_LIST_SELECT, { count: "exact" })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });

  if (normalized.filter !== "ALL") {
    request = request.eq("payment_status", normalized.filter as PaymentStatus);
  }

  try {
    return await fetchBoundedAdminPage({
      requestedPage: normalized.page,
      fetchRange: async (from, to) => {
        const result = await request.range(from, to);
        return {
          data: (result.data as OrderWithVoucherItems[] | null) ?? null,
          count: result.count,
          error: result.error,
        };
      },
    });
  } catch (error) {
    console.error("Error fetching orders:", error);
    throw error;
  }
}

export async function getAdminOrderById(
  id: string,
): Promise<OrderWithVoucherItems | null> {
  await requireAdminPermission(AdminPermission.ORDERS_VIEW);
  if (!id.trim()) {
    return null;
  }

  const { data, error } = await getAdminClient()
    .from("orders")
    .select(ORDER_ADMIN_LIST_SELECT)
    .eq("id", id)
    .maybeSingle();

  if (error) {
    console.error("Error fetching admin order:", error);
    return null;
  }

  return (data as OrderWithVoucherItems | null) ?? null;
}

export async function getOrdersTotalCount(): Promise<number> {
  await requireAdminPermission(AdminPermission.ORDERS_VIEW);

  const { count, error } = await getAdminClient()
    .from("orders")
    .select("id", { count: "exact", head: true });

  if (error) {
    console.error("Error counting orders:", error);
    throw error;
  }

  return count ?? 0;
}

const ORDER_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UPDATABLE_PAYMENT_STATUSES: readonly PaymentStatus[] = [
  "PENDING",
  "COMPLETED",
  "FAILED",
  "REFUNDED",
];

/**
 * Manually set an order's payment status (admin "Tandai lunas").
 * Inputs come straight from the client, so the id and status are validated
 * here after the permission check.
 */
export async function updateOrderStatus(
  id: string,
  status: PaymentStatus
): Promise<boolean> {
  const access = await requireAdminPermission(
    AdminPermission.ORDERS_UPDATE_PAYMENT_STATUS
  );

  if (
    typeof id !== "string" ||
    !ORDER_ID_PATTERN.test(id) ||
    !UPDATABLE_PAYMENT_STATUSES.includes(status)
  ) {
    return false;
  }

  const supabase = getAdminClient();
  const { error } = await supabase
    .from("orders")
    .update({ payment_status: status } satisfies OrderUpdate)
    .eq("id", id);

  if (error) {
    console.error("Error updating order status:", error);
    return false;
  }

  logAdminAudit(access, {
    action: "order.payment_status_update",
    target: id,
    details: { status },
  });

  revalidateOrderAdminData();
  return true;
}

export async function deleteOrderHard(id: string): Promise<DestructiveOrderActionResult> {
  const access = await requireAdminPermission(AdminPermission.ORDERS_DELETE_HARD);

  const normalizedId = id.trim();
  if (!normalizedId) {
    return createDeleteFailureResult("ID pembelian tidak valid.");
  }

  const result = await hardDeleteOrdersTransactional([normalizedId]);

  if (result.success) {
    logAdminAudit(access, {
      action: "order.hard_delete",
      target: normalizedId,
      details: {
        deletedOrderCount: result.deletedOrderCount,
        deletedVoucherCount: result.deletedVoucherCount,
        deletedReviewCount: result.deletedReviewCount,
        deletedWebhookEventCount: result.deletedWebhookEventCount,
      },
    });
  }

  return result;
}

export async function clearAllOrdersHard(): Promise<DestructiveOrderActionResult> {
  const access = await requireAdminPermission(AdminPermission.ORDERS_DELETE_HARD);
  const result = await hardDeleteOrdersTransactional();

  if (result.success) {
    logAdminAudit(access, {
      action: "order.hard_delete_all",
      details: {
        deletedOrderCount: result.deletedOrderCount,
        deletedVoucherCount: result.deletedVoucherCount,
        deletedReviewCount: result.deletedReviewCount,
        deletedWebhookEventCount: result.deletedWebhookEventCount,
      },
    });
  }

  return result;
}
