"use client";

import { useEffect, useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  Building2,
  CheckCheck,
  Clock,
  CreditCard,
  Hash,
  Loader2,
  Trash2,
  Undo2,
  Wallet,
} from "lucide-react";
import { DashboardHeader } from "@/components/admin/dashboard-header";
import { AdminListPagination } from "@/components/admin/admin-list-pagination";
import {
  AdminFilterBar,
  AdminPageBody,
  AdminPageIntro,
  AdminSurface,
} from "@/components/admin/admin-page";
import { AdminRowOverflowMenu } from "@/components/admin/admin-row-overflow-menu";
import { useToast } from "@/context/ToastContext";
import { useAdminListUrl } from "@/hooks/use-admin-list-url";
import type { AdminPage } from "@/lib/actions/admin-pagination";
import { formatCurrency } from "@/lib/constants";
import {
  deleteOrderHard,
  setOrderArchived,
  updateOrderStatus,
} from "@/lib/actions/orders";
import {
  canMarkOrderPaid,
  isOrderExpired,
  isPaidOrder,
  PAYMENT_STATUS_LABELS,
} from "@/lib/admin/order-lifecycle";
import {
  adminVoucherPath,
  isBundle,
  REASON_MAX_LENGTH,
  sessionProgress,
} from "@/lib/vouchers/admin";
import { VOUCHER_STATUS_LABELS, voucherStatus } from "@/lib/vouchers/status";
import { formatJakartaOrderDateTime } from "@/lib/format-date";
import { OrderStatusHistory } from "@/components/admin/order-status-history";
import { Textarea } from "@/components/ui/textarea";
import { sortOrderItems } from "@/lib/orderItems";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { buyerPath, formatBuyerPhone } from "@/lib/admin/buyer-phone";
import type { OrderWithVoucherItems } from "@/lib/database.types";
import {
  ResendVoucherDialog,
  VoucherDeliveryStatus,
} from "@/components/admin/voucher-resend-dialog";
import { getVoucherDeliveryOverview } from "@/lib/actions/voucher-resend";
import type { VoucherDeliveryOverview } from "@/lib/voucher-resend/shared";

interface PurchasesClientProps {
  initialPage: AdminPage<OrderWithVoucherItems>;
  canUpdatePaymentStatus: boolean;
  canDeletePurchases: boolean;
  canResendVoucher?: boolean;
  focusedOrder?: OrderWithVoucherItems | null;
}


type PaymentStatus = OrderWithVoucherItems["payment_status"];

type OrderRow = OrderWithVoucherItems & { isSyncing?: boolean };

type OptimisticOrderUpdate =
  | { type: "status"; id: string; status: PaymentStatus }
  | { type: "remove"; id: string };

function applyOptimisticOrderUpdate(
  rows: OrderRow[],
  update: OptimisticOrderUpdate,
): OrderRow[] {
  switch (update.type) {
    case "status":
      return rows.map((order) =>
        order.id === update.id
          ? {
              ...order,
              payment_status: update.status,
              expired_at: update.status === "COMPLETED" ? null : order.expired_at,
              isSyncing: true,
            }
          : order,
      );
    case "remove":
      return rows.filter((order) => order.id !== update.id);
  }
}

function getStatusBadgeVariant(status: OrderWithVoucherItems["payment_status"]) {
  if (status === "COMPLETED") {
    return "default" as const;
  }

  if (status === "PENDING") {
    return "secondary" as const;
  }

  return "destructive" as const;
}

function getStatusBadgeClassName(status: OrderWithVoucherItems["payment_status"]) {
  if (status === "COMPLETED") {
    return "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300";
  }

  if (status === "PENDING") {
    return "border-amber-500/20 bg-amber-500/10 text-amber-700 hover:bg-amber-500/10 dark:text-amber-300";
  }

  return "border-destructive/20 bg-destructive/10 text-destructive hover:bg-destructive/10";
}

function getOrderServiceSummary(order: OrderWithVoucherItems) {
  const orderItems = sortOrderItems(order.order_items);
  if (orderItems.length === 0) {
    return "-";
  }

  const firstServiceName = orderItems[0].services?.name || "Voucher";
  return orderItems.length === 1
    ? firstServiceName
    : `${firstServiceName} +${orderItems.length - 1} lainnya`;
}

function getOrderVoucherSummary(order: OrderWithVoucherItems) {
  const orderItems = sortOrderItems(order.order_items);
  const fulfilledCount = orderItems.filter((item) => Boolean(item.vouchers)).length;
  if (orderItems.length === 1) {
    return orderItems[0].vouchers?.code || "Menunggu";
  }

  if (fulfilledCount === orderItems.length) {
    return `${orderItems.length} voucher`;
  }

  if (fulfilledCount === 0) {
    return "Menunggu";
  }

  return `${fulfilledCount}/${orderItems.length} voucher`;
}

function itemVoucherNote(voucher: OrderWithVoucherItems["order_items"][number]["vouchers"]) {
  if (!voucher) return null;
  const status = voucherStatus(voucher);
  const parts = [
    status === "ACTIVE" ? null : VOUCHER_STATUS_LABELS[status],
    isBundle(voucher)
      ? sessionProgress(voucher.redeemed_session_count, voucher.session_count)
      : null,
    voucher.archived_at ? "Diarsipkan" : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}

export function PurchasesClient({
  initialPage,
  canUpdatePaymentStatus,
  canDeletePurchases,
  canResendVoucher = false,
  focusedOrder = null,
}: PurchasesClientProps) {
  const { showToast } = useToast();

  // Rows come from the server page; mutations layer optimistic updates on top
  // inside transitions. The order actions revalidate /admin/purchases, so the
  // fresh page replaces the optimistic rows in the same transition, and the
  // server clamps the page number if a deletion emptied the last page.
  const [orders, applyOptimisticUpdate] = useOptimistic<
    OrderRow[],
    OptimisticOrderUpdate
  >(initialPage.rows, applyOptimisticOrderUpdate);
  const [isUpdatingStatus, startStatusTransition] = useTransition();
  const [isDeletePending, startDeleteTransition] = useTransition();
  const {
    query: searchQuery,
    setQuery: setSearchQuery,
    filter: statusFilter,
    setFilter: setStatusFilter,
    setPage,
    isPending: isListPending,
  } = useAdminListUrl({
    filterParam: "status",
  });
  const [openedOrder, setSelectedOrder] = useState<OrderWithVoucherItems | null>(
    focusedOrder,
  );
  // Open ?order= once per id. A revalidation brings a new object for the same
  // order and must not reopen a dialog the admin closed.
  const [focusedId, setFocusedId] = useState(focusedOrder?.id ?? null);
  if ((focusedOrder?.id ?? null) !== focusedId) {
    setFocusedId(focusedOrder?.id ?? null);
    if (focusedOrder) setSelectedOrder(focusedOrder);
  }
  // Prefer the fresh server row, so the detail follows a status change.
  const selectedOrder = openedOrder
    ? (orders.find((order) => order.id === openedOrder.id) ??
      (focusedOrder?.id === openedOrder.id ? focusedOrder : openedOrder))
    : null;
  const committedStatus = (
    initialPage.rows.find((order) => order.id === selectedOrder?.id) ?? selectedOrder
  )?.payment_status;
  const [pendingDeleteOrder, setPendingDeleteOrder] =
    useState<OrderWithVoucherItems | null>(null);
  const [pendingCompleteOrder, setPendingCompleteOrder] =
    useState<OrderWithVoucherItems | null>(null);
  const [pendingRefundOrder, setPendingRefundOrder] =
    useState<OrderWithVoucherItems | null>(null);
  const [refundReason, setRefundReason] = useState("");
  const [delivery, setDelivery] = useState<{
    key: string | null;
    failed: boolean;
    vouchers: VoucherDeliveryOverview[];
  }>({ key: null, failed: false, vouchers: [] });
  const [deliveryReload, setDeliveryReload] = useState(0);
  const [resendTarget, setResendTarget] = useState<VoucherDeliveryOverview | null>(null);
  const selectedOrderId = selectedOrder?.id ?? null;
  const selectedOrderPaid = selectedOrder?.payment_status === "COMPLETED";

  const deliveryKey = `${selectedOrderId}:${deliveryReload}`;

  useEffect(() => {
    if (!selectedOrderId || !selectedOrderPaid) {
      return;
    }
    let cancelled = false;
    getVoucherDeliveryOverview(selectedOrderId)
      .then((result) => {
        if (cancelled) return;
        setDelivery(
          result.status === "ok"
            ? { key: deliveryKey, failed: false, vouchers: result.vouchers }
            : { key: deliveryKey, failed: true, vouchers: [] },
        );
      })
      .catch(() => {
        if (!cancelled) {
          setDelivery({ key: deliveryKey, failed: true, vouchers: [] });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedOrderId, selectedOrderPaid, deliveryKey]);

  const showDelivery = canResendVoucher && selectedOrderPaid;
  const deliveryLoading = delivery.key !== deliveryKey;
  const deliveryFor = (voucherId: string | null | undefined) =>
    voucherId && !deliveryLoading
      ? delivery.vouchers.find((entry) => entry.voucherId === voucherId) ?? null
      : null;

  const deletingOrderId = isDeletePending ? pendingDeleteOrder?.id : null;

  const closeDeleteDialog = () => {
    if (isDeletePending) {
      return;
    }

    setPendingDeleteOrder(null);
  };

  const closeDetailOf = (orderId: string) =>
    setSelectedOrder((current) => (current?.id === orderId ? null : current));

  const openRefund = (order: OrderWithVoucherItems) => {
    setRefundReason("");
    setPendingRefundOrder(order);
  };

  const handleUpdateOrderStatus = (
    orderId: string,
    newStatus: PaymentStatus,
    reason?: string,
  ) => {
    if (isUpdatingStatus || isDeletePending) {
      return;
    }

    startStatusTransition(async () => {
      applyOptimisticUpdate({ type: "status", id: orderId, status: newStatus });

      try {
        const result = reason
          ? await updateOrderStatus(orderId, newStatus, reason)
          : await updateOrderStatus(orderId, newStatus);
        if (result.success) {
          setSelectedOrder((current) =>
            current?.id === orderId
              ? { ...current, payment_status: newStatus, expired_at: null }
              : current,
          );
        }
        showToast(
          result.message,
          !result.success ? "error" : result.warning ? "info" : "success",
        );
      } catch (error) {
        console.error("Failed to update order status:", error);
        showToast("Gagal memperbarui status pembayaran.", "error");
      }
    });
  };

  const handleArchiveOrder = (order: OrderWithVoucherItems) => {
    if (isUpdatingStatus || isDeletePending) {
      return;
    }
    const archived = !order.archived_at;

    startStatusTransition(async () => {
      applyOptimisticUpdate({ type: "remove", id: order.id });

      try {
        const result = await setOrderArchived(order.id, archived);
        if (result.success) closeDetailOf(order.id);
        showToast(result.message, result.success ? "success" : "error");
      } catch (error) {
        console.error("Failed to archive purchase:", error);
        showToast("Gagal mengubah arsip pembelian.", "error");
      }
    });
  };

  const handleDeleteOrder = () => {
    if (!pendingDeleteOrder || isDeletePending) {
      return;
    }

    const orderId = pendingDeleteOrder.id;

    startDeleteTransition(async () => {
      applyOptimisticUpdate({ type: "remove", id: orderId });

      try {
        const result = await deleteOrderHard(orderId);

        if (!result.success) {
          showToast(result.message, "error");
          return;
        }

        closeDetailOf(orderId);
        showToast(result.message, "success");
        setPendingDeleteOrder(null);
      } catch (error) {
        console.error("Failed to hard delete purchase:", error);
        showToast("Gagal menghapus penjualan secara permanen.", "error");
      }
    });
  };

  const isDeleteDialogOpen = pendingDeleteOrder !== null;
  const isDeleteBusy = isDeletePending;
  const isBusy = isUpdatingStatus || isDeletePending;

  return (
    <>
      <DashboardHeader title="Penjualan" showActions={false} />
      <AdminPageBody>
        <AdminPageIntro description="Pantau pembelian voucher dan status pembayaran." />

        <AdminSurface busy={isListPending}>
          <AdminFilterBar className="mb-4">
            <Input
              placeholder="Cari nama, WhatsApp, email, atau kode voucher"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              className="flex-1"
            />
            <Select
              value={statusFilter}
              onValueChange={setStatusFilter}
            >
              <SelectTrigger className="w-full md:w-44">
                <SelectValue placeholder="Semua status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Semua status</SelectItem>
                <SelectItem value="PENDING">Menunggu</SelectItem>
                <SelectItem value="COMPLETED">Lunas</SelectItem>
                <SelectItem value="FAILED">Gagal</SelectItem>
                <SelectItem value="REFUNDED">Dikembalikan</SelectItem>
                <SelectItem value="ARCHIVED">Arsip</SelectItem>
              </SelectContent>
            </Select>
          </AdminFilterBar>

            <div className="space-y-3 p-4 md:hidden">
              {orders.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  Tidak ada penjualan.
                </p>
              ) : (
                orders.map((order) => (
                  <article key={order.id} className="rounded-xl border border-border p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <Link href={buyerPath(order.customer_phone)} className="font-medium hover:underline">
                          {order.customer_name}
                        </Link>
                        <p className="text-sm text-muted-foreground">
                          {formatBuyerPhone(order.customer_phone)}
                        </p>
                      </div>
                      <p className="text-sm font-medium tabular-nums">
                        {formatCurrency(order.total_amount)}
                      </p>
                    </div>
                    {isOrderExpired(order) ? (
                      <p className="mt-2 text-xs text-muted-foreground">Kedaluwarsa</p>
                    ) : null}
                    <Button
                      type="button"
                      variant="outline"
                      className="mt-4 min-h-11 w-full"
                      onClick={() => setSelectedOrder(order)}
                    >
                      Detail
                    </Button>
                  </article>
                ))
              )}
            </div>
            <div className="hidden md:block">
            <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Pembeli</TableHead>
                    <TableHead>Order</TableHead>
                    <TableHead>Voucher</TableHead>
                    <TableHead>Jumlah</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Tanggal</TableHead>
                    <TableHead className="w-12 text-right">
                      <span className="sr-only">Aksi</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orders.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={7}
                        className="py-8 text-center text-sm text-muted-foreground"
                      >
                        Tidak ada penjualan.
                      </TableCell>
                    </TableRow>
                  ) : (
                    orders.map((order) => {
                      const isStatusBusy = Boolean(order.isSyncing);
                      const isRowDeleteBusy = deletingOrderId === order.id;
                      const voucherLabel = getOrderVoucherSummary(order);
                      const singleVoucher =
                        order.order_items.length === 1 ? order.order_items[0].vouchers : null;

                      return (
                        <TableRow key={order.id} className="border-border/70">
                          <TableCell>
                            <Link
                              href={buyerPath(order.customer_phone)}
                              className="font-medium text-foreground hover:underline"
                            >
                              {order.customer_name}
                            </Link>
                            <p className="text-sm text-muted-foreground">
                              {formatBuyerPhone(order.customer_phone)}
                            </p>
                          </TableCell>
                          <TableCell>
                            <p className="font-mono text-xs text-muted-foreground">
                              {order.payment_order_id || "-"}
                            </p>
                          </TableCell>
                          <TableCell>
                            {singleVoucher ? (
                              <Link
                                href={adminVoucherPath(singleVoucher)}
                                className="font-mono text-sm hover:underline"
                              >
                                {voucherLabel}
                              </Link>
                            ) : (
                              <p className="font-mono text-sm">{voucherLabel}</p>
                            )}
                          </TableCell>
                          <TableCell className="tabular-nums">
                            {formatCurrency(order.total_amount)}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={getStatusBadgeVariant(
                                order.payment_status,
                              )}
                              className={getStatusBadgeClassName(
                                order.payment_status,
                              )}
                            >
                              {PAYMENT_STATUS_LABELS[order.payment_status]}
                            </Badge>
                            {isOrderExpired(order) ? (
                              <p className="mt-1 text-xs text-muted-foreground">Kedaluwarsa</p>
                            ) : null}
                          </TableCell>
                          <TableCell>
                            {new Date(order.created_at).toLocaleDateString("id-ID")}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-2">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="min-h-11"
                                onClick={() => setSelectedOrder(order)}
                              >
                                Detail
                              </Button>
                              <AdminRowOverflowMenu
                                label={`Buka aksi ${order.payment_order_id || order.customer_name}`}
                                busy={isStatusBusy || isRowDeleteBusy}
                                disabled={isStatusBusy || isDeleteBusy}
                              >
                                <DropdownMenuItem
                                  onSelect={() => setSelectedOrder(order)}
                                >
                                  <ArrowUpRight />
                                  Detail
                                </DropdownMenuItem>
                                {canUpdatePaymentStatus && canMarkOrderPaid(order) ? (
                                  <DropdownMenuItem
                                    onSelect={() => setPendingCompleteOrder(order)}
                                  >
                                    <CheckCheck />
                                    Tandai lunas
                                  </DropdownMenuItem>
                                ) : null}
                                {canUpdatePaymentStatus &&
                                order.payment_status === "COMPLETED" ? (
                                  <DropdownMenuItem
                                    variant="destructive"
                                    onSelect={() => openRefund(order)}
                                  >
                                    <Undo2 />
                                    Tandai refund
                                  </DropdownMenuItem>
                                ) : null}
                                {canDeletePurchases ? (
                                  <>
                                    <DropdownMenuSeparator />
                                    {isPaidOrder(order) ? (
                                      <DropdownMenuItem
                                        onSelect={() => handleArchiveOrder(order)}
                                      >
                                        {order.archived_at ? <ArchiveRestore /> : <Archive />}
                                        {order.archived_at ? "Keluarkan dari arsip" : "Arsipkan"}
                                      </DropdownMenuItem>
                                    ) : (
                                      <DropdownMenuItem
                                        variant="destructive"
                                        onSelect={() => setPendingDeleteOrder(order)}
                                      >
                                        <Trash2 />
                                        Hapus
                                      </DropdownMenuItem>
                                    )}
                                  </>
                                ) : null}
                              </AdminRowOverflowMenu>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
            <AdminListPagination
              itemLabel="pembelian"
              page={initialPage.page}
              totalCount={initialPage.totalCount}
              totalPages={initialPage.totalPages}
              onPageChange={setPage}
              disabled={isListPending || isUpdatingStatus || isDeletePending}
            />
          </AdminSurface>
      </AdminPageBody>

      <Dialog
        open={Boolean(selectedOrder)}
        onOpenChange={(open) => !open && setSelectedOrder(null)}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Detail penjualan</DialogTitle>
            <DialogDescription>
              Pembeli, voucher, dan pembayaran untuk transaksi ini.
            </DialogDescription>
          </DialogHeader>

          {selectedOrder ? (
            <div className="space-y-4">
              <div className="rounded-xl bg-muted/50 p-4">
                <h4 className="mb-2 text-sm font-medium text-muted-foreground">
                  Pembeli
                </h4>
                <Link
                  href={buyerPath(selectedOrder.customer_phone)}
                  className="font-medium hover:underline"
                >
                  {selectedOrder.customer_name}
                </Link>
                <p className="text-sm text-muted-foreground">
                  {selectedOrder.customer_email}
                </p>
                <p className="text-sm text-muted-foreground">
                  {formatBuyerPhone(selectedOrder.customer_phone)}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-3 min-h-11"
                  onClick={() => {
                    void navigator.clipboard.writeText(selectedOrder.customer_phone);
                    showToast("Nomor WhatsApp disalin.", "success");
                  }}
                >
                  Salin WhatsApp
                </Button>
              </div>

              <div className="rounded-xl bg-muted/50 p-4">
                <h4 className="mb-2 text-sm font-medium text-muted-foreground">
                  Pesanan
                </h4>
                <div className="space-y-2">
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground">Layanan</span>
                    <span className="text-right font-medium">
                      {getOrderServiceSummary(selectedOrder)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground">Item</span>
                    <span className="font-medium">
                      {selectedOrder.order_items.length}
                    </span>
                  </div>
                  {selectedOrder.discount_amount > 0 ? (
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">
                        Diskon{selectedOrder.discount_code ? ` (${selectedOrder.discount_code})` : ""}
                      </span>
                      <span className="font-medium">
                        -{formatCurrency(selectedOrder.discount_amount)}
                      </span>
                    </div>
                  ) : null}
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground">Jumlah</span>
                    <span className="font-medium">
                      {formatCurrency(selectedOrder.total_amount)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground">Penyedia</span>
                    <span className="font-medium uppercase">
                      {selectedOrder.payment_provider || "-"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground">Status</span>
                    <span className="flex flex-wrap items-center justify-end gap-2">
                      {isOrderExpired(selectedOrder) ? (
                        <span className="text-sm text-muted-foreground">Kedaluwarsa</span>
                      ) : null}
                      {selectedOrder.archived_at ? (
                        <span className="text-sm text-muted-foreground">Diarsipkan</span>
                      ) : null}
                      <Badge
                        variant={getStatusBadgeVariant(
                          selectedOrder.payment_status,
                        )}
                      >
                        {PAYMENT_STATUS_LABELS[selectedOrder.payment_status]}
                      </Badge>
                    </span>
                  </div>
                  {isOrderExpired(selectedOrder) && selectedOrder.expired_at ? (
                    <p className="text-sm text-muted-foreground">
                      Pembayaran tidak diterima sampai{" "}
                      {formatJakartaOrderDateTime(selectedOrder.expired_at)}. Pembelian ini
                      masih bisa ditandai lunas jika pembayaran sudah masuk.
                    </p>
                  ) : null}
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground">Kode voucher</span>
                    <span className="font-mono text-sm">
                      {getOrderVoucherSummary(selectedOrder)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-muted/50 p-4">
                <h4 className="mb-3 text-sm font-medium text-muted-foreground">
                  Item voucher
                </h4>
                <div className="space-y-3">
                  {sortOrderItems(selectedOrder.order_items).map((item, index) => (
                    <div
                      key={item.id}
                      className="rounded-lg border border-border bg-background p-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-medium">
                            {index + 1}. {item.services?.name || "Voucher"}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            Penerima: {item.recipient_name}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            Pengiriman: {item.delivery_method} ke{" "}
                            {item.send_to === "RECIPIENT" ? "penerima" : "pembeli"}
                          </p>
                          {itemVoucherNote(item.vouchers) ? (
                            <p className="text-sm text-muted-foreground">
                              {itemVoucherNote(item.vouchers)}
                            </p>
                          ) : null}
                        </div>
                        <div className="text-right">
                          <p className="font-medium">{formatCurrency(item.final_unit_price)}</p>
                          {item.vouchers ? (
                            <Link
                              href={adminVoucherPath(item.vouchers)}
                              className="font-mono text-xs text-muted-foreground hover:underline"
                            >
                              {item.vouchers.code}
                            </Link>
                          ) : (
                            <p className="font-mono text-xs text-muted-foreground">Menunggu</p>
                          )}
                        </div>
                      </div>
                      {showDelivery ? (
                        <VoucherDeliveryStatus
                          overview={deliveryFor(item.vouchers?.id)}
                          loading={deliveryLoading}
                          failed={delivery.failed}
                          onResend={setResendTarget}
                        />
                      ) : null}
                    </div>
                  ))}

                  {selectedOrder.order_items.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      Pesanan ini tidak punya item voucher.
                    </p>
                  ) : null}
                </div>
              </div>

              <details className="rounded-xl bg-muted/50 p-4">
                <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium text-muted-foreground">
                  <CreditCard className="size-4" />
                  Detail pembayaran
                </summary>
                <div className="mt-3">
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex items-center gap-1 text-muted-foreground">
                      <Hash className="size-3.5" />
                      ID order
                    </span>
                    <span className="max-w-[200px] break-all text-right font-mono text-xs">
                      {selectedOrder.payment_order_id || "-"}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex items-center gap-1 text-muted-foreground">
                      <Hash className="size-3.5" />
                      ID transaksi
                    </span>
                    <span className="max-w-[200px] break-all text-right font-mono text-xs">
                      {selectedOrder.payment_transaction_id || "-"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="flex items-center gap-1 text-muted-foreground">
                      <Wallet className="size-3.5" />
                      Metode pembayaran
                    </span>
                    <span className="text-right capitalize">
                      {(
                        selectedOrder.scalev_payment_method ||
                        selectedOrder.payment_type
                      )?.replace(/_/g, " ") || "-"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="flex items-center gap-1 text-muted-foreground">
                      <Building2 className="size-3.5" />
                      Order eksternal
                    </span>
                    <span className="max-w-[200px] break-all text-right font-mono text-xs">
                      {selectedOrder.scalev_order_id || "-"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="flex items-center gap-1 text-muted-foreground">
                      <Hash className="size-3.5" />
                      Referensi PG
                    </span>
                    <span className="max-w-[200px] break-all text-right font-mono text-xs">
                      {selectedOrder.scalev_pg_reference_id || "-"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="flex items-center gap-1 text-muted-foreground">
                      <Clock className="size-3.5" />
                      Waktu transaksi
                    </span>
                    <span className="text-right text-sm">
                      {selectedOrder.payment_transaction_time
                        ? new Date(
                            selectedOrder.payment_transaction_time,
                          ).toLocaleString("id-ID")
                        : "-"}
                    </span>
                  </div>
                </div>
                </div>
              </details>

              <OrderStatusHistory
                key={`${selectedOrder.id}:${committedStatus}`}
                orderId={selectedOrder.id}
              />

              <div className="text-xs text-muted-foreground">
                <p>
                  Dibuat:{" "}
                  {new Date(selectedOrder.created_at).toLocaleString("id-ID")}
                </p>
              </div>

              <DialogFooter className="sm:flex-wrap">
                <Button
                  variant="outline"
                  onClick={() => setSelectedOrder(null)}
                >
                  Tutup
                </Button>
                {canDeletePurchases && isPaidOrder(selectedOrder) ? (
                  <Button
                    variant="outline"
                    disabled={isBusy}
                    onClick={() => handleArchiveOrder(selectedOrder)}
                  >
                    {selectedOrder.archived_at ? "Keluarkan dari arsip" : "Arsipkan"}
                  </Button>
                ) : null}
                {canDeletePurchases && !isPaidOrder(selectedOrder) ? (
                  <Button
                    variant="outline"
                    disabled={isBusy}
                    className="text-destructive hover:text-destructive"
                    onClick={() => setPendingDeleteOrder(selectedOrder)}
                  >
                    Hapus
                  </Button>
                ) : null}
                {canUpdatePaymentStatus && selectedOrder.payment_status === "COMPLETED" ? (
                  <Button
                    variant="outline"
                    disabled={isBusy}
                    className="text-destructive hover:text-destructive"
                    onClick={() => openRefund(selectedOrder)}
                  >
                    Tandai refund
                  </Button>
                ) : null}
                {canUpdatePaymentStatus && canMarkOrderPaid(selectedOrder) ? (
                  <Button
                    disabled={isBusy}
                    onClick={() => setPendingCompleteOrder(selectedOrder)}
                  >
                    Tandai lunas
                  </Button>
                ) : null}
              </DialogFooter>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <ResendVoucherDialog
        open={Boolean(resendTarget)}
        orderId={selectedOrder?.id ?? ""}
        overview={resendTarget}
        onOpenChange={(open) => {
          if (!open) setResendTarget(null);
        }}
        onSent={(message) => {
          showToast(message, "success");
          setDeliveryReload((count) => count + 1);
        }}
        onWhatsAppCopied={(message) => {
          showToast(message, "success");
          setDeliveryReload((count) => count + 1);
        }}
      />

      <Dialog
        open={Boolean(pendingCompleteOrder)}
        onOpenChange={(open) => !open && setPendingCompleteOrder(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Tandai lunas?</DialogTitle>
            <DialogDescription>
              {pendingCompleteOrder && isOrderExpired(pendingCompleteOrder)
                ? "Pembelian ini sudah kedaluwarsa. "
                : ""}
              Status pembayaran {pendingCompleteOrder?.customer_name} menjadi lunas,
              lalu voucher diterbitkan dan dikirim. Lakukan ini hanya jika pembayaran
              sudah diterima.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingCompleteOrder(null)}>
              Batal
            </Button>
            <Button
              onClick={() => {
                if (!pendingCompleteOrder) return;
                const orderId = pendingCompleteOrder.id;
                setPendingCompleteOrder(null);
                handleUpdateOrderStatus(orderId, "COMPLETED");
              }}
            >
              Ya, tandai lunas
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(pendingRefundOrder)}
        onOpenChange={(open) => !open && setPendingRefundOrder(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Tandai refund?</DialogTitle>
            <DialogDescription>
              Pembelian {pendingRefundOrder?.customer_name} ditandai dikembalikan.
              Semua voucher yang belum dipakai akan dibatalkan, termasuk sisa sesi
              pada paket. Tindakan ini hanya mencatat refund dan tidak mengirim uang
              ke pembeli. Tindakan ini tidak bisa dibatalkan.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <label htmlFor="refund-reason" className="block text-sm text-muted-foreground">
              Alasan (opsional)
            </label>
            <Textarea
              id="refund-reason"
              value={refundReason}
              maxLength={REASON_MAX_LENGTH}
              onChange={(event) => setRefundReason(event.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingRefundOrder(null)}>
              Batal
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (!pendingRefundOrder) return;
                const orderId = pendingRefundOrder.id;
                setPendingRefundOrder(null);
                handleUpdateOrderStatus(orderId, "REFUNDED", refundReason.trim() || undefined);
              }}
            >
              Ya, tandai refund
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={isDeleteDialogOpen}
        onOpenChange={(open) => !open && closeDeleteDialog()}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                <AlertTriangle className="size-5" />
              </div>
              <div className="space-y-1 text-left">
                <DialogTitle>Hapus penjualan permanen?</DialogTitle>
                <DialogDescription className="text-left">
                  Penjualan yang belum dibayar ini beserta item dan riwayat webhook
                  terkait akan terhapus. Tindakan ini tidak bisa dibatalkan.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          {pendingDeleteOrder ? (
            <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-sm">
              <p className="font-medium text-foreground">
                {pendingDeleteOrder.customer_name}
              </p>
              <p className="text-muted-foreground">
                {pendingDeleteOrder.customer_email}
              </p>
              <p className="mt-2 text-muted-foreground">
                ID order:{" "}
                <span className="font-mono">
                  {pendingDeleteOrder.payment_order_id || pendingDeleteOrder.id}
                </span>
              </p>
            </div>
          ) : null}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={closeDeleteDialog}
              disabled={isDeleteBusy}
            >
              Batal
            </Button>
            <Button
              variant="destructive"
              onClick={handleDeleteOrder}
              disabled={isDeleteBusy}
              className="min-w-[160px]"
            >
              {isDeleteBusy ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Trash2 className="size-4" />
              )}
              Hapus permanen
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
