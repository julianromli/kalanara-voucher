import Link from "next/link";
import { DashboardHeader } from "@/components/admin/dashboard-header";
import {
  AdminPageBody,
  AdminSurface,
} from "@/components/admin/admin-page";
import type { AdminBuyer } from "@/lib/actions/buyers";
import { formatBuyerPhone } from "@/lib/admin/buyer-phone";
import { formatCurrency } from "@/lib/constants";
import { sortOrderItems } from "@/lib/orderItems";
import type { OrderWithVoucherItems } from "@/lib/database.types";
import { formatMemberDate } from "@/lib/membership/format";
import { whatsAppLink } from "@/lib/membership/templates";
import { MemberBadge } from "@/components/admin/member-badge";
import { Badge } from "@/components/ui/badge";
import { isOrderExpired, PAYMENT_STATUS_LABELS } from "@/lib/admin/order-lifecycle";
import { adminVoucherPath } from "@/lib/vouchers/admin";

interface BuyerDetailClientProps {
  buyer: AdminBuyer;
  orders: OrderWithVoucherItems[];
}

function issuedVouchers(order: OrderWithVoucherItems) {
  return sortOrderItems(order.order_items).flatMap((item) =>
    item.vouchers ? [item.vouchers] : [],
  );
}

// Server component: rendered from the buyer detail page after access checks.
export function BuyerDetailClient({ buyer, orders }: BuyerDetailClientProps) {
  const waHref = whatsAppLink(
    buyer.phone,
    `Halo ${buyer.customerName.split(" ")[0] || buyer.customerName}`,
  );

  return (
    <>
      <DashboardHeader
        title={buyer.customerName}
        showActions={false}
        titleSlot={buyer.member ? <MemberBadge member={buyer.member} /> : null}
      />
      <AdminPageBody>
        <p className="text-sm text-muted-foreground">
          <Link href="/admin/buyers" className="underline-offset-4 hover:underline">
            Pembeli
          </Link>
        </p>

        <AdminSurface>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">WhatsApp</dt>
              <dd className="mt-0.5 text-sm text-pretty text-foreground">
                {waHref ? (
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Buka WhatsApp ${formatBuyerPhone(buyer.phone)}`}
                    className="underline underline-offset-4"
                  >
                    {formatBuyerPhone(buyer.phone)}
                  </a>
                ) : (
                  formatBuyerPhone(buyer.phone)
                )}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">Email</dt>
              <dd className="mt-0.5 text-sm text-pretty text-foreground">{buyer.customerEmail}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">Terakhir</dt>
              <dd className="mt-0.5 text-sm text-foreground">{formatMemberDate(buyer.lastOrderAt)}</dd>
            </div>
          </dl>
          <div className="mt-4 flex flex-wrap gap-x-8 gap-y-3 border-t border-border pt-4">
            <div>
              <p className="text-xs text-muted-foreground">Pembelian</p>
              <p className="font-sans text-xl font-semibold tabular-nums">{buyer.orderCount}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Voucher</p>
              <p className="font-sans text-xl font-semibold tabular-nums">{buyer.voucherCount}</p>
            </div>
          </div>
        </AdminSurface>

        {buyer.otherNames.length > 0 ? (
          <p className="text-sm text-muted-foreground">
            Nama lain pada pembelian sebelumnya: {buyer.otherNames.join(", ")}
          </p>
        ) : null}


        <div className="space-y-3">
          {orders.map((order) => {
            const vouchers = issuedVouchers(order);
            return (
              <AdminSurface key={order.id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <Link
                      href={`/admin/purchases?order=${order.id}`}
                      className="font-medium text-foreground hover:underline"
                    >
                      {order.payment_order_id || "Pembelian"}
                    </Link>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {new Date(order.created_at).toLocaleString("id-ID")}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-medium tabular-nums">{formatCurrency(order.total_amount)}</p>
                    <Badge variant="outline" className="mt-1">
                      {isOrderExpired(order)
                        ? "Kedaluwarsa"
                        : (PAYMENT_STATUS_LABELS[order.payment_status] ?? order.payment_status)}
                    </Badge>
                    {order.archived_at ? (
                      <p className="mt-1 text-xs text-muted-foreground">Diarsipkan</p>
                    ) : null}
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {vouchers.length === 0 ? (
                    <span className="text-sm text-muted-foreground">Voucher belum terbit</span>
                  ) : (
                    vouchers.map((voucher) => (
                      <Link
                        key={voucher.code}
                        href={adminVoucherPath(voucher)}
                        className="rounded-full bg-muted px-2.5 py-1 font-mono text-xs text-foreground hover:bg-muted/70"
                      >
                        {voucher.code}
                      </Link>
                    ))
                  )}
                </div>
              </AdminSurface>
            );
          })}
        </div>
      </AdminPageBody>
    </>
  );
}
