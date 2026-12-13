import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AdminShell } from "@/components/admin/admin-shell";
import { getFollowUpBadgeCount } from "@/lib/actions/members";
import {
  parseSidebarOpenCookie,
  SIDEBAR_COOKIE_NAME,
} from "@/lib/admin/sidebar-state";
import { getCurrentAdminAccess } from "@/lib/auth/admin-rbac-server";
import { AuthProvider, type User } from "@/context/AuthContext";

export default async function ProtectedAdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const access = await getCurrentAdminAccess();

  if (!access) {
    redirect("/admin/login?error=unauthorized");
  }

  const user: User = {
    id: access.userId,
    email: access.email,
    name: access.name,
    role: access.role,
  };

  const [cookieStore, followUpCount] = await Promise.all([
    cookies(),
    getFollowUpBadgeCount().catch(() => 0),
  ]);
  const sidebarDefaultOpen = parseSidebarOpenCookie(
    cookieStore.get(SIDEBAR_COOKIE_NAME)?.value,
  );

  return (
    <AuthProvider user={user}>
      <AdminShell
        followUpCount={followUpCount}
        sidebarDefaultOpen={sidebarDefaultOpen}
      >
        {children}
      </AdminShell>
    </AuthProvider>
  );
}
