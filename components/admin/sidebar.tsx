"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Search01Icon,
  DashboardSquare01Icon,
  SparklesIcon,
  Ticket01Icon,
  Settings02Icon,
  HelpCircleIcon,
  Logout01Icon,
  Leaf01Icon,
  ShoppingBag01Icon,
  StarIcon,
  Tag01Icon,
  DiscountTag01Icon,
  UserGroupIcon,
  Megaphone01Icon,
  LoyaltyCardIcon,
  ReloadIcon,
} from "@hugeicons/core-free-icons";
import { AdminPermission } from "@/lib/auth/admin-rbac";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
} from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { useAuth } from "@/context/AuthContext";

interface NavItem {
  icon: typeof DashboardSquare01Icon;
  label: string;
  href: string;
  requiredPermission: AdminPermission;
}

const primaryNavItems: NavItem[] = [
  {
    icon: DashboardSquare01Icon,
    label: "Dashboard",
    href: "/admin/dashboard",
    requiredPermission: AdminPermission.DASHBOARD_VIEW_OPERATIONAL,
  },
  {
    icon: LoyaltyCardIcon,
    label: "Member",
    href: "/admin/members",
    requiredPermission: AdminPermission.MEMBERS_OPERATE,
  },
  {
    icon: ReloadIcon,
    label: "Follow up",
    href: "/admin/members/follow-up",
    requiredPermission: AdminPermission.MEMBERS_OPERATE,
  },
  {
    icon: Ticket01Icon,
    label: "Voucher",
    href: "/admin/vouchers",
    requiredPermission: AdminPermission.VOUCHERS_MANAGE,
  },
  {
    icon: ShoppingBag01Icon,
    label: "Penjualan",
    href: "/admin/purchases",
    requiredPermission: AdminPermission.ORDERS_VIEW,
  },
  {
    icon: UserGroupIcon,
    label: "Pembeli",
    href: "/admin/buyers",
    requiredPermission: AdminPermission.ORDERS_VIEW,
  },
  {
    icon: SparklesIcon,
    label: "Layanan",
    href: "/admin/services",
    requiredPermission: AdminPermission.SERVICES_MANAGE,
  },
  {
    icon: DiscountTag01Icon,
    label: "Promosi",
    href: "/admin/promotions",
    requiredPermission: AdminPermission.SERVICES_MANAGE,
  },
  {
    icon: Tag01Icon,
    label: "Kode Promo",
    href: "/admin/discount-codes",
    requiredPermission: AdminPermission.DISCOUNT_CODES_MANAGE,
  },
  {
    icon: StarIcon,
    label: "Ulasan",
    href: "/admin/reviews",
    requiredPermission: AdminPermission.REVIEWS_MANAGE,
  },
  {
    icon: Megaphone01Icon,
    label: "CRM",
    href: "/admin/crm",
    requiredPermission: AdminPermission.CRM_MANAGE,
  },
  {
    icon: UserGroupIcon,
    label: "Pengguna",
    href: "/admin/users",
    requiredPermission: AdminPermission.USERS_MANAGE,
  },
];

const secondaryNavItems: NavItem[] = [
  {
    icon: Settings02Icon,
    label: "Pengaturan",
    href: "/admin/settings",
    requiredPermission: AdminPermission.SETTINGS_MANAGE_SENSITIVE,
  },
  {
    icon: HelpCircleIcon,
    label: "Bantuan",
    href: "/admin/help",
    requiredPermission: AdminPermission.DASHBOARD_VIEW_OPERATIONAL,
  },
];

function isNavItemActive(href: string, pathname: string) {
  if (href === "/admin/members") {
    return (
      pathname === "/admin/members" ||
      pathname.startsWith("/admin/members/settings")
    );
  }

  if (href === "/admin/members/follow-up") {
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  return pathname === href;
}

interface AdminSidebarProps extends React.ComponentProps<typeof Sidebar> {
  followUpCount?: number;
}

export function AdminSidebar({
  followUpCount = 0,
  ...props
}: AdminSidebarProps) {
  const pathname = usePathname();
  const { hasPermission, logout, user } = useAuth();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [navQuery, setNavQuery] = useState("");
  const [optimisticActiveRoute, setOptimisticActiveRoute] = useState<{
    href: string;
    sourcePathname: string;
  } | null>(null);
  const activeHref =
    optimisticActiveRoute?.sourcePathname === pathname
      ? optimisticActiveRoute.href
      : pathname;
  const normalizedNavQuery = navQuery.trim().toLowerCase();
  const filterNavItems = (items: NavItem[]) =>
    items.filter(
      (item) =>
        hasPermission(item.requiredPermission) &&
        (!normalizedNavQuery ||
          item.label.toLowerCase().includes(normalizedNavQuery)),
    );
  const filteredPrimaryItems = filterNavItems(primaryNavItems);
  const filteredSecondaryItems = filterNavItems(secondaryNavItems);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const renderNavItem = (item: NavItem) => {
    const isActive = isNavItemActive(item.href, activeHref);
    const showFollowUpCount =
      item.href === "/admin/members/follow-up" && followUpCount > 0;

    return (
      <SidebarMenuItem key={item.href}>
        <SidebarMenuButton asChild isActive={isActive} className="h-9 text-sm">
          <Link
            href={item.href}
            aria-current={isActive ? "page" : undefined}
            onClick={() =>
              setOptimisticActiveRoute({
                href: item.href,
                sourcePathname: pathname,
              })
            }
          >
            <HugeiconsIcon icon={item.icon} size={16} />
            <span>{item.label}</span>
            {showFollowUpCount ? (
              <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-muted px-1.5 text-xs font-medium text-muted-foreground">
                {followUpCount}
              </span>
            ) : null}
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  };

  return (
    <Sidebar className="lg:border-r-0!" collapsible="offcanvas" {...props}>
      <SidebarHeader className="pb-0">
        <div className="px-2 py-3">
          <div className="flex items-center justify-between">
            <Link
              href="/admin/dashboard"
              className="flex items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() =>
                setOptimisticActiveRoute({
                  href: "/admin/dashboard",
                  sourcePathname: pathname,
                })
              }
            >
              <div className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-sage-500 to-sage-700 text-white shadow-sm">
                <HugeiconsIcon icon={Leaf01Icon} size={18} />
              </div>
              <div className="flex min-w-0 flex-col leading-tight">
                <span className="text-sm font-semibold text-sidebar-foreground">
                  Kalanara Spa
                </span>
                <span className="text-xs text-muted-foreground">Panel Admin</span>
              </div>
            </Link>
          </div>

          <div className="relative mt-4">
            <label htmlFor="admin-nav-search" className="sr-only">
              Cari halaman
            </label>
            <HugeiconsIcon
              icon={Search01Icon}
              size={16}
              className="pointer-events-none absolute top-1/2 left-2.5 z-10 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              ref={searchInputRef}
              id="admin-nav-search"
              type="search"
              value={navQuery}
              onChange={(event) => setNavQuery(event.target.value)}
              placeholder="Cari halaman"
              className="h-8 bg-background pr-12 pl-8 text-sm placeholder:text-muted-foreground"
            />
            <div className="pointer-events-none absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-0.5 rounded border border-border bg-sidebar px-1.5 py-0.5">
              <span className="text-[10px] leading-none font-medium text-muted-foreground">
                ⌘
              </span>
              <Kbd className="h-auto min-w-0 border-0 bg-transparent px-0 py-0 text-[10px] leading-none">
                K
              </Kbd>
            </div>
          </div>
        </div>
      </SidebarHeader>

      <SidebarContent>
        <SidebarSeparator />

        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {filteredPrimaryItems.length === 0 &&
              filteredSecondaryItems.length === 0 ? (
                <p className="px-2 py-2 text-xs text-muted-foreground">
                  Tidak ada halaman
                </p>
              ) : (
                filteredPrimaryItems.map(renderNavItem)
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {filteredSecondaryItems.length > 0 ? (
          <>
            <SidebarSeparator />
            <SidebarGroup>
              <SidebarGroupContent>
                <SidebarMenu>{filteredSecondaryItems.map(renderNavItem)}</SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </>
        ) : null}
      </SidebarContent>

      <SidebarFooter className="p-4">
        <div className="mb-3 flex items-center gap-3 rounded-xl bg-muted/50 px-2 py-2">
          <div className="flex size-8 items-center justify-center rounded-full bg-primary text-sm font-medium text-primary-foreground">
            {user?.name?.charAt(0).toUpperCase() || "A"}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{user?.name || "Admin"}</p>
            <p className="truncate text-xs text-muted-foreground">
              {user?.email || "admin@kalanara.com"}
            </p>
          </div>
        </div>

        <form action={logout}>
          <Button
            type="submit"
            variant="outline"
            size="sm"
            className="w-full justify-start gap-2 border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
          >
            <HugeiconsIcon icon={Logout01Icon} size={16} />
            Keluar
          </Button>
        </form>
      </SidebarFooter>
    </Sidebar>
  );
}
