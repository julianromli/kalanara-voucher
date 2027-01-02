import { getAllServices, getServiceLocations } from "@/lib/actions/services";
import { getAllServiceCategories } from "@/lib/actions/service-categories";
import { requireAdminRouteAccess } from "@/lib/auth/admin-rbac-server";
import { ServicesClient } from "@/components/admin/services-client";

export default async function AdminServicesPage() {
  await requireAdminRouteAccess("/admin/services");
  const [services, categories, locations] = await Promise.all([
    getAllServices(),
    getAllServiceCategories(),
    getServiceLocations(),
  ]);

  return (
    <ServicesClient
      initialServices={services}
      initialCategories={categories}
      initialLocations={locations}
    />
  );
}
