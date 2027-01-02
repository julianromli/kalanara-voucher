import { normalizeAdminListParams } from "@/lib/actions/admin-pagination";
import {
  getVoucherAdminSummary,
  getVouchersPage,
} from "@/lib/actions/vouchers";
import { requireAdminRouteAccess } from "@/lib/auth/admin-rbac-server";
import { VOUCHER_ADMIN_FILTERS } from "@/lib/vouchers/admin";
import { VouchersClient } from "@/components/admin/vouchers-client";

interface AdminVouchersPageProps {
  searchParams: Promise<{
    page?: string | string[];
    query?: string | string[];
    status?: string | string[];
  }>;
}

export default async function AdminVouchersPage({
  searchParams,
}: AdminVouchersPageProps) {
  await requireAdminRouteAccess("/admin/vouchers");
  const raw = await searchParams;
  const params = normalizeAdminListParams(
    {
      page: raw.page,
      query: raw.query,
      filter: raw.status,
    },
    VOUCHER_ADMIN_FILTERS,
  );
  const [vouchersPage, voucherSummary] = await Promise.all([
    getVouchersPage(params),
    getVoucherAdminSummary(),
  ]);

  return (
    <VouchersClient
      initialPage={vouchersPage}
      initialSummary={voucherSummary}
    />
  );
}
