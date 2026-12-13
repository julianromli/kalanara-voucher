import type { ReactNode } from "react";
import { AdminSidebar } from "@/components/admin/sidebar";
import { SidebarProvider } from "@/components/ui/sidebar";

interface AdminShellProps {
  children: ReactNode;
  followUpCount?: number;
  /** Restored from the `sidebar_state` cookie by the protected layout. */
  sidebarDefaultOpen?: boolean;
}

export function AdminShell({
  children,
  followUpCount = 0,
  sidebarDefaultOpen = true,
}: AdminShellProps) {
  return (
    <SidebarProvider defaultOpen={sidebarDefaultOpen} className="bg-sidebar">
      <AdminSidebar followUpCount={followUpCount} />
      <div className="h-svh w-full overflow-hidden lg:p-2">
        <div className="flex h-full w-full flex-col items-center justify-start overflow-hidden bg-background lg:rounded-xl lg:border">
          {children}
        </div>
      </div>
    </SidebarProvider>
  );
}
