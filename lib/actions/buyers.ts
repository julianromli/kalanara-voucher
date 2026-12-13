"use server";

import { AdminPermission } from "@/lib/auth/admin-rbac";
import { requireAdminPermission } from "@/lib/auth/admin-rbac-server";
import {
  ADMIN_PAGE_SIZE,
  buildAdminPage,
  type AdminListParams,
  type AdminPage,
} from "@/lib/actions/admin-pagination";
import {
  attachMemberLinks,
  type BuyerMemberLink,
  type MemberMatchRecord,
} from "@/lib/admin/buyer-member-match";
import { normalizeBuyerPhone } from "@/lib/admin/buyer-phone";
import { normalizeMemberPhone } from "@/lib/membership/phone";
import { jakartaDateISO } from "@/lib/membership/format";
import { groupStampsByMember, type MemberStampRow } from "@/lib/membership/stamp-groups";
import { getAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import type { OrderWithVoucherItems } from "@/lib/database.types";

const BUYER_ORDER_SELECT =
  "id, customer_email, customer_name, customer_phone, payment_status, payment_provider, total_amount, created_at, payment_order_id, vouchers:vouchers!orders_voucher_id_fkey(id, code, services(name, duration)), order_items(id, voucher_id, recipient_name, delivery_method, send_to, sort_order, created_at, unit_price, services(name), vouchers:vouchers!order_items_voucher_id_fkey(code))";

export interface AdminBuyer {
  phone: string;
  customerName: string;
  customerEmail: string;
  orderCount: number;
  voucherCount: number;
  lastOrderAt: string;
  otherNames: string[];
  member: BuyerMemberLink | null;
}

interface BuyerRpcRow {
  phone: string;
  customer_name: string;
  customer_email: string;
  order_count: number;
  voucher_count: number;
  last_order_at: string;
  other_names: string[] | null;
}

function toAdminBuyer(row: BuyerRpcRow): AdminBuyer {
  return {
    phone: row.phone,
    customerName: row.customer_name,
    customerEmail: row.customer_email,
    orderCount: Number(row.order_count),
    voucherCount: Number(row.voucher_count),
    lastOrderAt: row.last_order_at,
    otherNames: row.other_names ?? [],
    member: null,
  };
}

function memberPhoneCandidates(phone: string): string[] {
  return [normalizeMemberPhone(phone), normalizeBuyerPhone(phone)].filter(
    (value): value is string => Boolean(value),
  );
}

// Loads only the members stored under these phones, and only their stamps.
async function loadMemberMatchRecords(phones: string[]): Promise<MemberMatchRecord[]> {
  if (phones.length === 0) return [];

  const supabase = getAdminClient();
  const { data: members, error } = await supabase
    .from("members")
    .select("id, phone, member_code, cycle_start, base_tier")
    .in("phone", phones);
  if (error) {
    console.error("Error finding members for buyers:", error);
    throw error;
  }
  if (!members?.length) return [];

  const ids = members.map((member) => member.id);
  const stampsResult = await fetchAllRows<MemberStampRow & { id: string }>(() =>
    supabase
      .from("member_stamps")
      .select("id, member_id, cycle_start, visit_date, created_at, voided_at")
      .in("member_id", ids),
  );
  if (stampsResult.error) {
    console.error("Error finding member stamps for buyers:", stampsResult.error);
    throw stampsResult.error;
  }

  const stampsByMember = groupStampsByMember(stampsResult.data);
  return members.map((member) => ({
    id: member.id,
    phone: member.phone,
    memberCode: member.member_code,
    cycleStart: member.cycle_start,
    baseTier: member.base_tier,
    stamps: stampsByMember.get(member.id) ?? [],
  }));
}

export async function getBuyersPage(
  params: AdminListParams,
): Promise<AdminPage<AdminBuyer>> {
  await requireAdminPermission(AdminPermission.ORDERS_VIEW);
  const { data, error } = await getAdminClient().rpc("list_admin_buyers", {
    search_query: params.query,
  });

  if (error) {
    console.error("Error fetching buyers:", error);
    throw error;
  }

  const buyers = ((data as BuyerRpcRow[] | null) ?? []).map(toAdminBuyer);
  const from = (params.page - 1) * ADMIN_PAGE_SIZE;
  const pageBuyers = buyers.slice(from, from + ADMIN_PAGE_SIZE);
  const members = await loadMemberMatchRecords([
    ...new Set(pageBuyers.flatMap((buyer) => memberPhoneCandidates(buyer.phone))),
  ]);
  const linked = attachMemberLinks(pageBuyers, members, jakartaDateISO());
  return buildAdminPage(linked, params.page, buyers.length);
}

export async function findMemberLinkByPhone(
  phone: string,
): Promise<BuyerMemberLink | null> {
  await requireAdminPermission(AdminPermission.ORDERS_VIEW);
  const phones = [...new Set(memberPhoneCandidates(phone))];
  if (phones.length === 0) return null;

  const members = await loadMemberMatchRecords(phones);
  if (members.length === 0) return null;

  const [linked] = attachMemberLinks([{ phone: phones[0] }], members, jakartaDateISO());
  return linked?.member ?? null;
}

export async function getBuyerOrders(
  phone: string,
): Promise<OrderWithVoucherItems[]> {
  await requireAdminPermission(AdminPermission.ORDERS_VIEW);
  const normalized = normalizeBuyerPhone(phone);
  if (!normalized) {
    return [];
  }

  const supabase = getAdminClient();
  const { data: orderRows, error } = await supabase.rpc("list_admin_buyer_orders", {
    buyer_phone: normalized,
  });

  if (error) {
    console.error("Error fetching buyer orders:", error);
    throw error;
  }

  const ids = (orderRows ?? []).map((order) => order.id);
  if (ids.length === 0) {
    return [];
  }

  const { data, error: detailError } = await supabase
    .from("orders")
    .select(BUYER_ORDER_SELECT)
    .in("id", ids);

  if (detailError) {
    console.error("Error fetching buyer order details:", detailError);
    throw detailError;
  }

  return ((data as unknown as OrderWithVoucherItems[] | null) ?? []).sort(
    (left, right) => right.created_at.localeCompare(left.created_at),
  );
}
