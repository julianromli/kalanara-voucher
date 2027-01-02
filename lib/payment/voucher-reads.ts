import "server-only";

import { getAdminClient } from "@/lib/supabase/admin";
import type { Database, Service, VoucherWithService } from "@/lib/database.types";
import { soldService } from "@/lib/payment/order-shape";
import type { PublicVoucherLookup } from "@/lib/types";
import { resolveServiceImageUrl } from "@/lib/utils/serviceImages";
import { voucherStatus } from "@/lib/vouchers/status";

// Service-role reads behind the public voucher routes (PDF download, public
// lookup). Kept out of "use server" modules so they are not callable as
// server actions; each route applies its own rate limit and checks.

// Every vouchers column except the deprecated source_order_id.
const VOUCHER_COLUMNS =
  "id, code, source_order_item_id, service_id, service_name, service_duration, recipient_name, recipient_email, sender_name, sender_message, purchase_date, expiry_date, is_redeemed, redeemed_at, amount, created_at, session_count, redeemed_session_count, voided_at, voided_by, void_reason, archived_at, archived_by";

type SessionRow = Pick<
  Database["public"]["Tables"]["voucher_sessions"]["Row"],
  "id" | "position" | "treatment_name" | "duration" | "redeemed_at"
>;

export async function getVoucherByCode(
  code: string,
): Promise<VoucherWithService | null> {
  const { data, error } = await getAdminClient()
    .from("vouchers")
    .select(`${VOUCHER_COLUMNS}, services(*)`)
    .eq("code", code.toUpperCase())
    .maybeSingle();

  if (error) {
    console.error("Error fetching voucher by code:", error);
    return null;
  }
  if (!data) {
    return null;
  }

  const voucher = data as unknown as VoucherWithService;
  return { ...voucher, services: soldService(voucher.services, voucher) as Service };
}

export async function getPublicVoucherLookupByCode(
  code: string,
): Promise<PublicVoucherLookup | null> {
  const { data: voucher, error } = await getAdminClient()
    .from("vouchers")
    .select(
      "code, recipient_name, expiry_date, is_redeemed, voided_at, amount, service_name, service_duration, services(name, duration, image_url), voucher_sessions(id, position, treatment_name, duration, redeemed_at)",
    )
    .eq("code", code.toUpperCase())
    .maybeSingle();

  if (error) {
    console.error("Error fetching public voucher by code:", error);
    return null;
  }
  if (!voucher) {
    return null;
  }

  const service = soldService(
    voucher.services as unknown as Pick<Service, "name" | "duration" | "image_url">,
    voucher,
  );
  const sessions = [...((voucher.voucher_sessions ?? []) as SessionRow[])].sort(
    (left, right) => left.position - right.position,
  );

  return {
    code: voucher.code,
    recipientName: voucher.recipient_name,
    expiryDate: voucher.expiry_date,
    isRedeemed: voucher.is_redeemed,
    amount: voucher.amount,
    service: {
      name: service?.name ?? voucher.service_name,
      duration: service?.duration ?? voucher.service_duration,
      image: resolveServiceImageUrl(service?.image_url),
    },
    status: voucherStatus(voucher),
    sessions: sessions.map((session) => ({
      position: session.position,
      name: session.treatment_name,
      duration: session.duration,
      redeemed: Boolean(session.redeemed_at),
    })),
  };
}
