import "server-only";

import { getAdminClient } from "@/lib/supabase/admin";
import type { VoucherWithService } from "@/lib/database.types";
import type { PublicVoucherLookup } from "@/lib/types";
import { resolveServiceImageUrl } from "@/lib/utils/serviceImages";

// Service-role reads behind the public voucher routes (PDF download, public
// lookup). Kept out of "use server" modules so they are not callable as
// server actions; each route applies its own rate limit and checks.

export async function getVoucherByCode(
  code: string,
): Promise<VoucherWithService | null> {
  const { data, error } = await getAdminClient()
    .from("vouchers")
    .select(`*, services(*)`)
    .eq("code", code.toUpperCase())
    .maybeSingle();

  if (error) {
    console.error("Error fetching voucher by code:", error);
    return null;
  }

  return data as VoucherWithService | null;
}

export async function getPublicVoucherLookupByCode(
  code: string,
): Promise<PublicVoucherLookup | null> {
  const voucher = await getVoucherByCode(code);
  if (!voucher) {
    return null;
  }

  return {
    code: voucher.code,
    recipientName: voucher.recipient_name,
    expiryDate: voucher.expiry_date,
    isRedeemed: voucher.is_redeemed,
    amount: voucher.amount,
    service: {
      name: voucher.services.name,
      duration: voucher.services.duration,
      image: resolveServiceImageUrl(voucher.services.image_url),
    },
  };
}
