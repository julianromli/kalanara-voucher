import { PromotionsClient } from "@/components/admin/catalog/promotions-client";
import { getPromotionAdminData } from "@/lib/actions/promotions";
import { requireAdminRouteAccess } from "@/lib/auth/admin-rbac-server";

export default async function AdminPromotionsPage() {
  await requireAdminRouteAccess("/admin/promotions");
  const { promotions, services } = await getPromotionAdminData();

  return <PromotionsClient promotions={promotions} services={services} />;
}
