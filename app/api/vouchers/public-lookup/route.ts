import { NextRequest, NextResponse } from "next/server";
import { getPublicVoucherLookupByCode } from "@/lib/payment/voucher-reads";
import { VOUCHER_CODE_PATTERN } from "@/lib/payment/voucher-code";
import {
  publicRateLimiters,
  rejectIfRateLimited,
} from "@/lib/public-rate-limits";

export async function GET(request: NextRequest) {
  const limited = rejectIfRateLimited(publicRateLimiters.voucherLookup, request);
  if (limited) {
    return limited;
  }

  const code = request.nextUrl.searchParams.get("code")?.trim().toUpperCase();

  if (!code) {
    return NextResponse.json(
      { error: "code is required" },
      { status: 400 }
    );
  }

  if (!VOUCHER_CODE_PATTERN.test(code)) {
    return NextResponse.json({ found: false }, { status: 404 });
  }

  const voucher = await getPublicVoucherLookupByCode(code);
  if (!voucher) {
    return NextResponse.json(
      { found: false },
      { status: 404 }
    );
  }

  return NextResponse.json({
    found: true,
    voucher,
  });
}
