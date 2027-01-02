import { formatCurrency } from "@/lib/constants";
import { DashboardHeader } from "@/components/admin/dashboard-header";
import { StatCard } from "@/components/admin/stat-card";
import { ChartCard } from "@/components/admin/chart-card";
import { RecentOrders } from "@/components/admin/recent-orders";
import { VoucherSummary } from "@/components/admin/voucher-summary";
import { AdminPageBody } from "@/components/admin/admin-page";
import { cn } from "@/lib/utils";
import type { DashboardStats } from "@/lib/actions/dashboard";

interface DashboardClientProps {
  stats: DashboardStats;
  userName?: string;
}

// Server component: the page already resolved access and stats.
export function DashboardClient({ stats, userName }: DashboardClientProps) {

  const {
    canManageReviews,
    canViewBusinessMetrics,
    totalRevenue,
    activeVouchers,
    redeemedVouchers,
    expiredVouchers,
    totalOrders,
    totalServices,
    totalVouchers,
    totalReviews,
    avgRating,
    revenueData,
    recentOrders,
    recentReviews,
  } = stats;

  const voucherStats = {
    active: activeVouchers,
    redeemed: redeemedVouchers,
    expired: expiredVouchers,
    // get_admin_dashboard_aggregates counts voided vouchers in the total only.
    voided: Math.max(0, totalVouchers - activeVouchers - redeemedVouchers - expiredVouchers),
  };

  return (
    <>
      <DashboardHeader userName={userName} />
      <AdminPageBody>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          {canViewBusinessMetrics ? (
            <StatCard
              title="Total Pendapatan"
              value={formatCurrency(totalRevenue)}
              icon="revenue"
              badge="Sepanjang Waktu"
            />
          ) : null}
          <StatCard
            title="Voucher Aktif"
            value={activeVouchers}
            icon="active"
            badge={canViewBusinessMetrics ? "Saat Ini" : "Operasional"}
          />
          <StatCard
            title="Total Pesanan"
            value={totalOrders}
            icon="orders"
            badge={canViewBusinessMetrics ? "Sepanjang Waktu" : "Hanya Baca"}
          />
          {canViewBusinessMetrics ? (
            <StatCard
              title="Rata-rata Rating"
              value={`${avgRating || "-"} / 5`}
              icon="rating"
              badge="Ulasan"
            />
          ) : (
            <>
              <StatCard
                title="Total Voucher"
                value={totalVouchers}
                icon="vouchers"
                badge="Sepanjang Waktu"
              />
              <StatCard
                title="Ditukar"
                value={redeemedVouchers}
                icon="redeemed"
                badge="Sepanjang Waktu"
              />
            </>
          )}
        </div>

        <div
          className={cn(
            "grid grid-cols-1 gap-6",
            canViewBusinessMetrics ? "lg:grid-cols-2" : "",
          )}
        >
          {canViewBusinessMetrics ? <ChartCard data={revenueData} /> : null}
          <RecentOrders orders={recentOrders} />
        </div>

        <div
          className={cn(
            "grid grid-cols-1 gap-6",
            canViewBusinessMetrics ? "lg:grid-cols-3" : "lg:grid-cols-2",
          )}
        >
          <div className={canViewBusinessMetrics ? "lg:col-span-2" : undefined}>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              {canViewBusinessMetrics ? (
                <StatCard
                  title="Layanan"
                  value={totalServices}
                  icon="services"
                />
              ) : null}
              <StatCard
                title="Total Voucher"
                value={totalVouchers}
                icon="vouchers"
              />
              <StatCard
                title="Ditukar"
                value={redeemedVouchers}
                icon="redeemed"
              />
              {canViewBusinessMetrics ? (
                <StatCard
                  title="Ulasan"
                  value={totalReviews}
                  icon="rating"
                />
              ) : (
                <StatCard
                  title="Kedaluwarsa"
                  value={expiredVouchers}
                  icon="expired"
                />
              )}
            </div>
          </div>
          <VoucherSummary
            stats={voucherStats}
            reviews={recentReviews}
            showReviews={canManageReviews}
          />
        </div>
      </AdminPageBody>
    </>
  );
}
