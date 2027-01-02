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
import {
  isRecordId,
  parseReason,
  REASON_TOO_LONG_MESSAGE,
} from "@/lib/admin/action-input";
import { ORDER_ADMIN_FILTERS, type OrderStatusEvent } from "@/lib/admin/order-lifecycle";
import { getAdminClient } from "@/lib/supabase/admin";
import type { OrderWithVoucherItems, PaymentStatus } from "@/lib/database.types";
import {
  ADMIN_ORDER_SELECT,
  shapeOrder,
  type RawOrder,
} from "@/lib/payment/order-shape";
import { getOrderForStatusById } from "@/lib/payment/order-status-reads";
import { createVoucherOnPaymentSuccess } from "@/lib/payment/voucher-service";
import type { AdminActionResult } from "@/lib/vouchers/admin";
import { rpcResult } from "@/lib/vouchers/status";

export interface DestructiveOrderActionResult {
  success: boolean;
  message: string;
  deletedOrderCount: number;
  deletedVoucherCount: number;
  deletedReviewCount: number;
  deletedWebhookEventCount: number;
}

export interface OrderStatusActionResult extends AdminActionResult {
  /** The status changed, but voucher delivery needs attention. */
  warning?: boolean;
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
  revalidatePath("/admin/vouchers", "page");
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
  orderIds: readonly string[]
): Promise<DestructiveOrderActionResult> {
  const supabase = getAdminClient();
  const { data, error } = await supabase.rpc("hard_delete_orders", {
    order_ids: [...orderIds],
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
  // An RPC takes its count option here; select() on an RPC ignores it.
  let request = (
    normalized.query
      ? supabase
          .rpc("search_admin_orders", { search_query: normalized.query }, { count: "exact" })
          .select(ADMIN_ORDER_SELECT)
      : supabase.from("orders").select(ADMIN_ORDER_SELECT, { count: "exact" })
  )
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });

  if (normalized.filter === "ARCHIVED") {
    request = request.not("archived_at", "is", null);
  } else {
    request = request.is("archived_at", null);
    if (normalized.filter !== "ALL") {
      request = request.eq("payment_status", normalized.filter as PaymentStatus);
    }
  }

  try {
    return await fetchBoundedAdminPage({
      requestedPage: normalized.page,
      fetchRange: async (from, to) => {
        const result = await request.range(from, to);
        const rows = result.data as unknown as RawOrder[] | null;
        return {
          data: rows?.map(shapeOrder) ?? null,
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
  if (!isRecordId(id)) {
    return null;
  }

  const { data, error } = await getAdminClient()
    .from("orders")
    .select(ADMIN_ORDER_SELECT)
    .eq("id", id)
    .maybeSingle();

  if (error) {
    console.error("Error fetching admin order:", error);
    return null;
  }

  return data ? shapeOrder(data as unknown as RawOrder) : null;
}

const LIFECYCLE_RANK: Record<PaymentStatus, number> = {
  PENDING: 1,
  FAILED: 2,
  COMPLETED: 3,
  REFUNDED: 4,
};

function lifecycleRank(event: { from_status: PaymentStatus | null; to_status: PaymentStatus }) {
  return event.from_status ? LIFECYCLE_RANK[event.to_status] : 0;
}

/** Payment status changes of one order, newest first. */
export async function getOrderStatusHistory(id: string): Promise<OrderStatusEvent[]> {
  await requireAdminPermission(AdminPermission.ORDERS_VIEW);
  if (!isRecordId(id)) {
    return [];
  }

  const { data, error } = await getAdminClient()
    .from("order_status_events")
    .select(
      "id, from_status, to_status, source, reason, created_at, actor:actors!order_status_events_actor_id_fkey(display_name)",
    )
    .eq("order_id", id)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Error fetching order status history:", error);
    throw error;
  }

  // Events of one transaction share created_at; follow the lifecycle then.
  const events = [...(data ?? [])].sort(
    (left, right) =>
      Date.parse(right.created_at) - Date.parse(left.created_at) ||
      lifecycleRank(right) - lifecycleRank(left),
  );

  return events.map((event) => ({
    id: event.id,
    fromStatus: event.from_status,
    toStatus: event.to_status,
    source: event.source,
    actorName: event.actor?.display_name ?? null,
    reason: event.reason,
    createdAt: event.created_at,
  }));
}

// No transition leads back to PENDING.
const UPDATABLE_PAYMENT_STATUSES: readonly PaymentStatus[] = [
  "COMPLETED",
  "FAILED",
  "REFUNDED",
];

const STATUS_FAILURES: Record<string, string> = {
  not_found: "Pembelian tidak ditemukan.",
  transition_rejected:
    "Status pembelian ini sudah berubah atau tidak bisa diubah. Muat ulang halaman.",
  no_items: "Pembelian ini tidak punya item, jadi tidak bisa ditandai lunas.",
};
const STATUS_FAILURE = "Gagal memperbarui status pembayaran.";

/** Delivers the vouchers the database issued. False when it needs a retry. */
async function deliverPaidOrder(id: string): Promise<boolean> {
  try {
    const order = await getOrderForStatusById(id);
    if (!order) {
      console.error("Paid order not found for voucher delivery:", id);
      return false;
    }
    const result = await createVoucherOnPaymentSuccess(order);
    if (!result.success) {
      console.error("Voucher delivery after manual payment failed:", id, result.error);
    }
    return result.success;
  } catch (error) {
    console.error("Voucher delivery after manual payment failed:", id, error);
    return false;
  }
}

/**
 * Manually set an order's payment status (admin "Tandai lunas" and "Tandai
 * refund"). The database issues or voids the vouchers in the same
 * transaction. Inputs come straight from the client, so they are validated
 * here after the permission check.
 */
export async function updateOrderStatus(
  id: string,
  status: PaymentStatus,
  reason?: string
): Promise<OrderStatusActionResult> {
  const access = await requireAdminPermission(
    AdminPermission.ORDERS_UPDATE_PAYMENT_STATUS
  );

  if (!isRecordId(id) || !UPDATABLE_PAYMENT_STATUSES.includes(status)) {
    return { success: false, message: STATUS_FAILURE };
  }
  const parsed = parseReason(reason);
  if (!parsed.ok) return { success: false, message: REASON_TOO_LONG_MESSAGE };

  const { data, error } = await getAdminClient().rpc("admin_set_order_status", {
    p_order_id: id,
    p_status: status,
    p_actor_id: access.userId,
    p_reason: parsed.reason,
  });

  if (error) {
    console.error("Error updating order status:", error);
    return { success: false, message: STATUS_FAILURE };
  }

  const body = rpcResult(data);
  if (body.status !== "ok") {
    return { success: false, message: STATUS_FAILURES[body.status] ?? STATUS_FAILURE };
  }

  logAdminAudit(access, {
    action: "order.payment_status_update",
    target: id,
    details: { status, previousStatus: body.previous_status },
  });

  const delivered = status === "COMPLETED" ? await deliverPaidOrder(id) : true;
  revalidateOrderAdminData();

  if (!delivered) {
    return {
      success: true,
      warning: true,
      message:
        "Pembelian ditandai lunas, tetapi voucher belum terkirim. Buka detail untuk mengirim ulang.",
    };
  }
  return {
    success: true,
    message:
      status === "REFUNDED"
        ? "Pembelian ditandai refund. Voucher yang belum dipakai dibatalkan."
        : "Status pembayaran diperbarui.",
  };
}

export async function setOrderArchived(
  id: string,
  archived: boolean
): Promise<AdminActionResult> {
  const access = await requireAdminPermission(AdminPermission.ORDERS_DELETE_HARD);
  if (!isRecordId(id) || typeof archived !== "boolean") {
    return { success: false, message: "ID pembelian tidak valid." };
  }

  const failure = archived
    ? "Gagal mengarsipkan pembelian."
    : "Gagal mengeluarkan pembelian dari arsip.";
  const { data, error } = await getAdminClient().rpc("set_order_archived", {
    p_order_id: id,
    p_archived: archived,
    p_actor_id: access.userId,
  });
  if (error) {
    console.error("Error archiving order:", error);
    return { success: false, message: failure };
  }

  const { status } = rpcResult(data);
  if (status !== "ok") {
    return {
      success: false,
      message:
        status === "not_paid"
          ? "Hanya pembelian lunas atau dikembalikan yang bisa diarsipkan."
          : status === "not_found"
            ? "Pembelian tidak ditemukan."
            : failure,
    };
  }

  logAdminAudit(access, {
    action: archived ? "order.archive" : "order.unarchive",
    target: id,
  });
  revalidateOrderAdminData();
  return {
    success: true,
    message: archived ? "Pembelian berhasil diarsipkan." : "Pembelian dikeluarkan dari arsip.",
  };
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
