import { redirect } from "next/navigation";
import { getCurrentAdminAccess } from "@/lib/auth/admin-rbac-server";

interface AdminLoginLayoutProps {
  children: React.ReactNode;
}

export default async function AdminLoginLayout({
  children,
}: Readonly<AdminLoginLayoutProps>) {
  // Signed-in admins never see the form; the redirect happens before render.
  if (await getCurrentAdminAccess()) {
    redirect("/admin/dashboard");
  }

  return children;
}
