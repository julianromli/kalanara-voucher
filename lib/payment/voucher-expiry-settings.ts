import "server-only";

import { getAdminClient } from "@/lib/supabase/admin";
import {
  DEFAULT_VOUCHER_EXPIRATION_DAYS,
  parseVoucherExpirationDays,
} from "@/lib/payment/voucher-expiry";

export async function getVoucherDefaultExpirationDays(): Promise<number> {
  const supabase = getAdminClient();
  const { data, error } = await supabase
    .from("app_settings")
    .select("voucher_validity_days")
    .eq("id", true)
    .maybeSingle();

  if (error) {
    console.error("Error fetching voucher default expiration days:", error);
    return DEFAULT_VOUCHER_EXPIRATION_DAYS;
  }

  return parseVoucherExpirationDays(data?.voucher_validity_days);
}
