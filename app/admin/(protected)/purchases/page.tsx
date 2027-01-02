import { PurchasesClient } from "@/components/admin/purchases-client";
import {
  normalizeAdminListParams,
} from "@/lib/actions/admin-pagination";
import { getAdminOrderById, getOrdersPage } from "@/lib/actions/orders";
import { ORDER_ADMIN_FILTERS } from "@/lib/admin/order-lifecycle";
import {
  AdminPermission,
  hasPermissionForRole,
} from "@/lib/auth/admin-rbac";
import { requireAdminRouteAccess } from "@/lib/auth/admin-rbac-server";

interface AdminPurchasesPageProps {
  searchParams: Promise<{
    page?: string | string[];
    query?: string | string[];
    status?: string | string[];
    order?: string | string[];
  }>;
}

export default async function AdminPurchasesPage({
  searchParams,
}: AdminPurchasesPageProps) {
  const access = await requireAdminRouteAccess("/admin/purchases");
  const raw = await searchParams;
  const params = normalizeAdminListParams(
    {
      page: raw.page,
      query: raw.query,
      filter: raw.status,
    },
    ORDER_ADMIN_FILTERS,
  );
  const orderId = Array.isArray(raw.order) ? raw.order[0] : raw.order;
  const canDeletePurchases = hasPermissionForRole(
    access.role,
    AdminPermission.ORDERS_DELETE_HARD,
  );
  const [ordersPage, focusedOrder] = await Promise.all([
    getOrdersPage(params),
    orderId ? getAdminOrderById(orderId) : Promise.resolve(null),
  ]);

  return (
    <PurchasesClient
      initialPage={ordersPage}
      focusedOrder={focusedOrder}
      canUpdatePaymentStatus={hasPermissionForRole(
        access.role,
        AdminPermission.ORDERS_UPDATE_PAYMENT_STATUS
      )}
      canDeletePurchases={canDeletePurchases}
      canResendVoucher={hasPermissionForRole(
        access.role,
        AdminPermission.ORDERS_RESEND_VOUCHER
      )}
    />
  );
}
