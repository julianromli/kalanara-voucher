"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { DASHBOARD_STATS_CACHE_TAG } from "@/lib/cache-tags";
import { AdminPermission } from "@/lib/auth/admin-rbac";
import {
  logAdminAudit,
  requireAdminPermission,
} from "@/lib/auth/admin-rbac-server";
import {
  escapePostgrestLike,
  fetchBoundedAdminPage,
  normalizeAdminListParams,
  type AdminListParams,
  type AdminPage,
} from "@/lib/actions/admin-pagination";
import { getAdminClient } from "@/lib/supabase/admin";
import { REVIEW_FAILURE_MESSAGES, type ReviewEligibility } from "@/lib/vouchers/review";
import { rpcResult } from "@/lib/vouchers/status";
import { resolveServiceImageUrl } from "@/lib/utils/serviceImages";

const REVIEW_ADMIN_LIST_SELECT =
  "id, rating, comment, customer_name";
const REVIEW_ADMIN_FILTERS = ["ALL", "1", "2", "3", "4", "5"] as const;

export interface ReviewAdminListRow {
  id: string;
  rating: number;
  comment: string | null;
  customer_name: string;
}

interface PublicReviewVoucherPreview {
  service: {
    name: string;
    image: string;
  };
  eligibility: ReviewEligibility;
}

const REVIEW_FAILED = "Gagal mengirim review. Silakan coba lagi.";

export async function getAdminReviewsPage(
  params: AdminListParams,
): Promise<AdminPage<ReviewAdminListRow>> {
  await requireAdminPermission(AdminPermission.REVIEWS_MANAGE);

  const normalized = normalizeAdminListParams(
    {
      page: String(params.page),
      query: params.query,
      filter: params.filter,
    },
    REVIEW_ADMIN_FILTERS,
  );
  const supabase = getAdminClient();
  let request = supabase
    .from("reviews")
    .select(REVIEW_ADMIN_LIST_SELECT, { count: "exact" })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });

  if (normalized.filter !== "ALL") {
    request = request.eq("rating", Number(normalized.filter));
  }

  if (normalized.query) {
    const pattern = `"%${escapePostgrestLike(normalized.query)}%"`;
    request = request.or(
      `customer_name.ilike.${pattern},comment.ilike.${pattern}`,
    );
  }

  try {
    return await fetchBoundedAdminPage({
      requestedPage: normalized.page,
      fetchRange: async (from, to) => {
        const result = await request.range(from, to);
        return {
          data: (result.data as ReviewAdminListRow[] | null) ?? null,
          count: result.count,
          error: result.error,
        };
      },
    });
  } catch (error) {
    console.error("Error fetching admin reviews:", error);
    throw error;
  }
}

export async function getPublicReviewVoucherByCode(
  code: string
): Promise<PublicReviewVoucherPreview | null> {
  if (typeof code !== "string" || !code.trim()) {
    return null;
  }

  const supabase = getAdminClient();
  const { data: voucher, error } = await supabase
    .from("voucher_overview")
    .select("id, service_name, image_url, redeemed_session_count")
    .eq("code", code.trim().toUpperCase())
    .maybeSingle();

  if (error) {
    console.error("Error fetching public review voucher:", error);
    return null;
  }
  if (!voucher) {
    return null;
  }

  const { data: review, error: reviewError } = await supabase
    .from("reviews")
    .select("id")
    .eq("voucher_id", voucher.id)
    .maybeSingle();
  if (reviewError) {
    console.error("Error checking for an existing review:", reviewError);
    return null;
  }

  return {
    service: {
      name: voucher.service_name,
      image: resolveServiceImageUrl(voucher.image_url),
    },
    eligibility: review
      ? "already_reviewed"
      : voucher.redeemed_session_count > 0
        ? "open"
        : "not_redeemed",
  };
}

export async function createPublicReview(
  voucherCode: string,
  review: { rating: number; comment?: string | null; customer_name: string }
): Promise<{ success: boolean; error?: string }> {
  if (typeof voucherCode !== "string" || !voucherCode.trim()) {
    return { success: false, error: REVIEW_FAILURE_MESSAGES.not_found };
  }
  const comment = review?.comment ?? null;
  if (
    !Number.isInteger(review?.rating) ||
    typeof review.customer_name !== "string" ||
    (comment !== null && typeof comment !== "string")
  ) {
    return { success: false, error: REVIEW_FAILURE_MESSAGES.invalid };
  }

  const { data, error } = await getAdminClient().rpc("submit_voucher_review", {
    p_code: voucherCode.trim().toUpperCase(),
    p_rating: review.rating,
    p_comment: comment,
    p_customer_name: review.customer_name,
  });

  if (error) {
    console.error("Error creating public review:", error);
    return { success: false, error: REVIEW_FAILED };
  }

  const { status } = rpcResult(data);
  if (status !== "ok") {
    return { success: false, error: REVIEW_FAILURE_MESSAGES[status] ?? REVIEW_FAILED };
  }

  // The review page is not revalidated: it shows its own thank-you screen.
  revalidateTag(DASHBOARD_STATS_CACHE_TAG, "max");
  return { success: true };
}

export async function deleteReview(id: string): Promise<boolean> {
  const access = await requireAdminPermission(AdminPermission.REVIEWS_MANAGE);

  const supabase = getAdminClient();
  const { error } = await supabase
    .from("reviews")
    .delete()
    .eq("id", id);

  if (!error) {
    logAdminAudit(access, {
      action: "review.delete",
      target: id,
    });

    revalidateTag(DASHBOARD_STATS_CACHE_TAG, "max");
    revalidatePath("/admin/reviews", "page");
  }

  return !error;
}
