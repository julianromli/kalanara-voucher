import { AdminHelp } from "@/components/admin/admin-help";
import { requireAdminRouteAccess } from "@/lib/auth/admin-rbac-server";

export default async function AdminHelpPage() {
  // Access was already resolved (and cached) by the protected layout, so this
  // page has no slow work of its own and needs no loading.tsx.
  await requireAdminRouteAccess("/admin/help");

  return <AdminHelp />;
}
