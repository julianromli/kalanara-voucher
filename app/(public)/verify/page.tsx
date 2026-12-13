import { headers } from "next/headers";
import {
  VerifyPageClient,
  type VoucherSearchResult,
} from "@/app/(public)/verify/verify-page-client";
import { getPublicVoucherLookupByCode } from "@/lib/payment/voucher-reads";
import { VOUCHER_CODE_PATTERN } from "@/lib/payment/voucher-code";
import { publicRateLimiters } from "@/lib/public-rate-limits";
import { getClientIp } from "@/lib/rate-limit";

interface VerifyPageProps {
  searchParams?: Promise<{
    code?: string | string[];
  }>;
}

/**
 * Looks up `?code=` on the server so a shared link renders its result in the
 * first paint. Shares the public lookup's per-IP limit; when that is spent the
 * code is only prefilled and the visitor can press Cek.
 */
async function lookupInitialCode(code: string): Promise<VoucherSearchResult | null> {
  const requestHeaders = await headers();
  const allowed = publicRateLimiters.voucherLookup(
    getClientIp(new Request("http://localhost", { headers: requestHeaders }))
  );
  if (!allowed) return null;

  if (!VOUCHER_CODE_PATTERN.test(code)) {
    return { code, found: false };
  }

  try {
    const voucher = await getPublicVoucherLookupByCode(code);
    return voucher ? { code, found: true, voucher } : { code, found: false };
  } catch (error) {
    console.error("Voucher verification failed:", error);
    return { code, found: false };
  }
}

// Rendered inside verify/loading.tsx's Suspense boundary, so the request-time
// reads here (searchParams, headers) stream in behind the skeleton.
export default async function VerifyPage({ searchParams }: VerifyPageProps) {
  const rawCode = (await searchParams)?.code;
  const code = (Array.isArray(rawCode) ? rawCode[0] : rawCode)?.trim().toUpperCase() || undefined;
  const initialResult = code ? await lookupInitialCode(code) : null;

  return <VerifyPageClient initialCode={code} initialResult={initialResult} />;
}
