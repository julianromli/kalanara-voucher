"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { DASHBOARD_STATS_CACHE_TAG } from "@/lib/cache-tags";
import { AdminPermission } from "@/lib/auth/admin-rbac";
import {
  logAdminAudit,
  requireAdminPermission,
  type AdminAccess,
} from "@/lib/auth/admin-rbac-server";
import {
  escapePostgrestLike,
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
import type { Database } from "@/lib/database.types";
import { getAdminClient } from "@/lib/supabase/admin";
import {
  VOUCHER_ADMIN_FILTERS,
  type AdminActionResult,
  type VoucherAdminDetail,
  type VoucherAdminListRow,
  type VoucherAdminSummary,
} from "@/lib/vouchers/admin";
import { isVoucherStatus, rpcResult, voucherStatus } from "@/lib/vouchers/status";

const VOUCHER_ADMIN_LIST_SELECT =
  "id, code, recipient_name, recipient_email, expiry_date, is_redeemed, status, list_amount, paid_amount, service_name, service_duration, session_count, redeemed_session_count, voided_at, void_reason, archived_at, order_id";

type OverviewRow = Pick<
  Database["public"]["Views"]["voucher_overview"]["Row"],
  Exclude<keyof VoucherAdminListRow, "amount" | "status"> | "list_amount" | "status"
>;

const FAILURE_MESSAGES: Record<string, string> = {
  not_found: "Voucher tidak ditemukan.",
  session_not_found: "Sesi ini tidak ada di voucher tersebut.",
  already_redeemed: "Voucher sudah pernah ditukarkan.",
  expired: "Voucher sudah kedaluwarsa.",
  voided: "Voucher sudah dibatalkan.",
  invalid: "Perpanjangan harus antara 1 dan 365 hari.",
  still_active: "Voucher yang masih aktif tidak bisa diarsipkan.",
};

const INVALID_ID: AdminActionResult = { success: false, message: "ID voucher tidak valid." };

function revalidateVoucherAdminData() {
  revalidateTag(DASHBOARD_STATS_CACHE_TAG, "max");
  revalidatePath("/admin/dashboard", "page");
  revalidatePath("/admin/vouchers", "page");
  revalidatePath("/admin/purchases", "page");
  revalidatePath("/review/[id]", "page");
}

function toListRow({ list_amount, status, ...row }: OverviewRow): VoucherAdminListRow {
  return {
    ...row,
    amount: list_amount,
    status: isVoucherStatus(status) ? status : voucherStatus(row),
  };
}

type RpcBody = ReturnType<typeof rpcResult>;

/** Runs one lifecycle RPC and turns its status into a result for staff. */
async function runVoucherRpc(
  access: AdminAccess,
  call: PromiseLike<{ data: unknown; error: unknown }>,
  options: {
    action: string;
    target: string | ((body: RpcBody) => string);
    details?: (body: RpcBody) => Record<string, unknown>;
    success: (body: RpcBody) => string;
    failure: string;
    failures?: Record<string, string>;
  },
): Promise<AdminActionResult> {
  const { data, error } = await call;
  if (error) {
    console.error(`Error in ${options.action}:`, error);
    return { success: false, message: options.failure };
  }

  const body = rpcResult(data);
  if (body.status !== "ok") {
    return {
      success: false,
      message:
        options.failures?.[body.status] ?? FAILURE_MESSAGES[body.status] ?? options.failure,
    };
  }

  logAdminAudit(access, {
    action: options.action,
    target: typeof options.target === "string" ? options.target : options.target(body),
    ...(options.details ? { details: options.details(body) } : {}),
  });
  revalidateVoucherAdminData();
  return { success: true, message: options.success(body) };
}

export async function getVouchersPage(
  params: AdminListParams,
): Promise<AdminPage<VoucherAdminListRow>> {
  await requireAdminPermission(AdminPermission.VOUCHERS_MANAGE);

  const normalized = normalizeAdminListParams(
    {
      page: String(params.page),
      query: params.query,
      filter: params.filter,
    },
    VOUCHER_ADMIN_FILTERS,
  );
  let request = getAdminClient()
    .from("voucher_overview")
    .select(VOUCHER_ADMIN_LIST_SELECT, { count: "exact" })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });

  if (normalized.filter === "ARCHIVED") {
    request = request.not("archived_at", "is", null);
  } else {
    request = request.is("archived_at", null);
    if (normalized.filter !== "ALL") {
      request = request.eq("status", normalized.filter);
    }
  }

  if (normalized.query) {
    const pattern = `"%${escapePostgrestLike(normalized.query)}%"`;
    request = request.or(
      ["code", "recipient_name", "recipient_email", "service_name"]
        .map((column) => `${column}.ilike.${pattern}`)
        .join(","),
    );
  }

  try {
    return await fetchBoundedAdminPage({
      requestedPage: normalized.page,
      fetchRange: async (from, to) => {
        const result = await request.range(from, to);
        return {
          data: result.data?.map(toListRow) ?? null,
          count: result.count,
          error: result.error,
        };
      },
    });
  } catch (error) {
    console.error("Error fetching vouchers:", error);
    throw error;
  }
}

export async function getVoucherAdminSummary(): Promise<VoucherAdminSummary> {
  await requireAdminPermission(AdminPermission.VOUCHERS_MANAGE);

  const { data, error } = await getAdminClient().rpc("get_voucher_status_counts");
  if (error) {
    console.error("Error counting voucher admin summary:", error);
    throw error;
  }

  const counts = data?.[0];
  return {
    active: Number(counts?.active ?? 0),
    redeemed: Number(counts?.redeemed ?? 0),
    expired: Number(counts?.expired ?? 0),
    voided: Number(counts?.voided ?? 0),
    archived: Number(counts?.archived ?? 0),
  };
}

/** Sessions and history of one voucher, newest event first. */
export async function getVoucherDetail(id: string): Promise<VoucherAdminDetail> {
  await requireAdminPermission(AdminPermission.VOUCHERS_MANAGE);
  if (!isRecordId(id)) {
    return { sessions: [], history: [] };
  }

  const supabase = getAdminClient();
  const [sessionsResult, historyResult] = await Promise.all([
    supabase
      .from("voucher_sessions")
      .select(
        "id, position, treatment_name, duration, redeemed_at, actor:actors!voucher_sessions_redeemed_by_fkey(display_name)",
      )
      .eq("voucher_id", id)
      .order("position", { ascending: true }),
    supabase
      .from("voucher_history")
      .select(
        "id, event_type, occurred_at, source, actor_name, reason, receipt_key, old_expiry_date, new_expiry_date, session_position, treatment_name",
      )
      .eq("voucher_id", id)
      .order("seq", { ascending: false }),
  ]);

  const error = sessionsResult.error ?? historyResult.error;
  if (error) {
    console.error("Error fetching voucher detail:", error);
    throw error;
  }

  return {
    sessions: (sessionsResult.data ?? []).map((session) => ({
      id: session.id,
      position: session.position,
      name: session.treatment_name,
      duration: session.duration,
      redeemedAt: session.redeemed_at,
      redeemedBy: session.actor?.display_name ?? null,
    })),
    history: (historyResult.data ?? []).map((event) => ({
      id: event.id,
      eventType: event.event_type,
      occurredAt: event.occurred_at,
      source: event.source,
      actorName: event.actor_name,
      reason: event.reason,
      receiptKey: event.receipt_key,
      oldExpiryDate: event.old_expiry_date,
      newExpiryDate: event.new_expiry_date,
      sessionPosition: event.session_position,
      sessionName: event.treatment_name,
    })),
  };
}

/** Redeems one session: the chosen one, or the next unused one. */
export async function redeemVoucher(
  code: string,
  sessionId?: string,
): Promise<AdminActionResult> {
  const access = await requireAdminPermission(AdminPermission.VOUCHERS_MANAGE);
  if (typeof code !== "string" || !code.trim()) {
    return { success: false, message: FAILURE_MESSAGES.not_found };
  }
  if (sessionId !== undefined && !isRecordId(sessionId)) {
    return { success: false, message: FAILURE_MESSAGES.session_not_found };
  }

  return runVoucherRpc(
    access,
    getAdminClient().rpc("redeem_voucher", {
      p_code: code.trim().toUpperCase(),
      p_actor_id: access.userId,
      p_source: "admin",
      p_session_id: sessionId ?? null,
    }),
    {
      action: "voucher.redeem",
      target: (body) => String(body.voucher_id),
      details: (body) => ({ code: body.code, sessionId: body.session_id }),
      success: (body) =>
        Number(body.session_count) > 1
          ? `Sesi ${body.treatment_name} berhasil ditukarkan. Sisa ${body.remaining_sessions} dari ${body.session_count} sesi.`
          : `Voucher ${body.code} berhasil ditukarkan.`,
      failure: "Gagal menukarkan voucher.",
      failures: sessionId ? { already_redeemed: "Sesi ini sudah pernah ditukarkan." } : undefined,
    },
  );
}

export async function extendVoucher(id: string, days: number): Promise<AdminActionResult> {
  const access = await requireAdminPermission(AdminPermission.VOUCHERS_MANAGE);
  if (!isRecordId(id)) return INVALID_ID;
  if (!Number.isInteger(days)) {
    return { success: false, message: FAILURE_MESSAGES.invalid };
  }

  return runVoucherRpc(
    access,
    getAdminClient().rpc("extend_voucher", {
      p_voucher_id: id,
      p_days: days,
      p_actor_id: access.userId,
    }),
    {
      action: "voucher.extend",
      target: id,
      details: () => ({ days }),
      success: () => `Voucher diperpanjang ${days} hari.`,
      failure: "Gagal memperpanjang voucher.",
    },
  );
}

export async function voidVoucher(id: string, reason?: string): Promise<AdminActionResult> {
  const access = await requireAdminPermission(AdminPermission.VOUCHERS_MANAGE);
  if (!isRecordId(id)) return INVALID_ID;
  const parsed = parseReason(reason);
  if (!parsed.ok) return { success: false, message: REASON_TOO_LONG_MESSAGE };

  return runVoucherRpc(
    access,
    getAdminClient().rpc("void_voucher", {
      p_voucher_id: id,
      p_actor_id: access.userId,
      p_reason: parsed.reason,
    }),
    {
      action: "voucher.void",
      target: id,
      success: () => "Voucher berhasil dibatalkan.",
      failure: "Gagal membatalkan voucher.",
    },
  );
}

export async function setVoucherArchived(
  id: string,
  archived: boolean,
): Promise<AdminActionResult> {
  const access = await requireAdminPermission(AdminPermission.VOUCHERS_MANAGE);
  if (!isRecordId(id) || typeof archived !== "boolean") return INVALID_ID;

  return runVoucherRpc(
    access,
    getAdminClient().rpc("set_voucher_archived", {
      p_voucher_id: id,
      p_archived: archived,
      p_actor_id: access.userId,
    }),
    {
      action: archived ? "voucher.archive" : "voucher.unarchive",
      target: id,
      success: () =>
        archived ? "Voucher berhasil diarsipkan." : "Voucher dikeluarkan dari arsip.",
      failure: archived ? "Gagal mengarsipkan voucher." : "Gagal mengeluarkan voucher dari arsip.",
    },
  );
}
