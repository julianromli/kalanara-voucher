"use server";

import { AdminPermission } from "@/lib/auth/admin-rbac";
import { requireAdminPermission } from "@/lib/auth/admin-rbac-server";
import {
  ADMIN_PAGE_SIZE,
  buildAdminPage,
  type AdminListParams,
  type AdminPage,
} from "@/lib/actions/admin-pagination";
import type { BuyerMemberLink } from "@/lib/admin/buyer-member-match";
import { ADMIN_ORDER_SELECT, shapeOrder, type RawOrder } from "@/lib/payment/order-shape";
import { customerPhoneKey } from "@/lib/phone";
import { getAdminClient } from "@/lib/supabase/admin";
import type { OrderWithVoucherItems } from "@/lib/database.types";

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

/** Membership per customers.phone. Buyers and members meet at customers.id. */
async function loadMemberLinks(phones: string[]): Promise<Map<string, BuyerMemberLink>> {
  const links = new Map<string, BuyerMemberLink>();
  if (phones.length === 0) return links;

  const supabase = getAdminClient();
  const { data: customers, error } = await supabase
    .from("customers")
    .select("id, phone")
    .in("phone", phones);
  if (error) {
    console.error("Error finding customers for buyers:", error);
    throw error;
  }
  if (!customers?.length) return links;

  const phoneByCustomer = new Map(customers.map((customer) => [customer.id, customer.phone]));
  const { data: members, error: memberError } = await supabase
    .from("member_status")
    .select("member_id, customer_id, member_code, effective_tier")
    .in("customer_id", [...phoneByCustomer.keys()])
    .order("member_id", { ascending: true });
  if (memberError) {
    console.error("Error finding members for buyers:", memberError);
    throw memberError;
  }

  for (const member of members ?? []) {
    const phone = phoneByCustomer.get(member.customer_id);
    if (!phone || links.has(phone)) continue;
    links.set(phone, {
      id: member.member_id,
      memberCode: member.member_code,
      effectiveTier: member.effective_tier,
    });
  }
  return links;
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
  const links = await loadMemberLinks(pageBuyers.map((buyer) => buyer.phone));
  const linked = pageBuyers.map((buyer) => ({
    ...buyer,
    member: links.get(buyer.phone) ?? null,
  }));
  return buildAdminPage(linked, params.page, buyers.length);
}

export async function findMemberLinkByPhone(
  phone: string,
): Promise<BuyerMemberLink | null> {
  await requireAdminPermission(AdminPermission.ORDERS_VIEW);
  const key = customerPhoneKey(phone);
  if (!key) return null;

  const links = await loadMemberLinks([key]);
  return links.get(key) ?? null;
}

export async function getBuyerOrders(
  phone: string,
): Promise<OrderWithVoucherItems[]> {
  await requireAdminPermission(AdminPermission.ORDERS_VIEW);
  const key = customerPhoneKey(phone);
  if (!key) {
    return [];
  }

  const { data, error } = await getAdminClient()
    .rpc("list_admin_buyer_orders", { buyer_phone: key })
    .select(ADMIN_ORDER_SELECT)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });

  if (error) {
    console.error("Error fetching buyer orders:", error);
    throw error;
  }

  return ((data as unknown as RawOrder[] | null) ?? []).map(shapeOrder);
}
