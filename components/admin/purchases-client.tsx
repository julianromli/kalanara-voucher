"use client";

import { useEffect, useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CheckCheck,
  Clock,
  CreditCard,
  Hash,
  Loader2,
  Trash2,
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
  clearAllOrdersHard,
  deleteOrderHard,
  updateOrderStatus,
} from "@/lib/actions/orders";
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
import { cn } from "@/lib/utils";
import type { OrderWithVoucherItems } from "@/lib/database.types";
import {
  ResendVoucherDialog,
  VoucherDeliveryStatus,
} from "@/components/admin/voucher-resend-dialog";
import { getVoucherDeliveryOverview } from "@/lib/actions/voucher-resend";
import type { VoucherDeliveryOverview } from "@/lib/voucher-resend/shared";

interface PurchasesClientProps {
  initialPage: AdminPage<OrderWithVoucherItems>;
  initialTotalCount: number;
  canUpdatePaymentStatus: boolean;
  canDeletePurchases: boolean;
  canResendVoucher?: boolean;
  focusedOrder?: OrderWithVoucherItems | null;
}

type DeleteMode = "single" | "all" | null;

type PaymentStatus = OrderWithVoucherItems["payment_status"];

type OrderRow = OrderWithVoucherItems & { isSyncing?: boolean };

type OptimisticOrderUpdate =
  | { type: "status"; id: string; status: PaymentStatus }
  | { type: "delete"; id: string }
  | { type: "clear" };

function applyOptimisticOrderUpdate(
  rows: OrderRow[],
  update: OptimisticOrderUpdate,
): OrderRow[] {
  switch (update.type) {
    case "status":
      return rows.map((order) =>
        order.id === update.id
          ? { ...order, payment_status: update.status, isSyncing: true }
          : order,
      );
    case "delete":
      return rows.filter((order) => order.id !== update.id);
    case "clear":
      return [];
  }
}

const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  PENDING: "Menunggu",
  COMPLETED: "Lunas",
  FAILED: "Gagal",
  REFUNDED: "Dikembalikan",
};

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
    return order.vouchers?.services?.name || "N/A";
  }

  if (orderItems.length === 1) {
    return orderItems[0].services?.name || order.vouchers?.services?.name || "N/A";
  }

  const firstServiceName =
    orderItems[0].services?.name || order.vouchers?.services?.name || "Voucher";
  return `${firstServiceName} +${orderItems.length - 1} lainnya`;
}

function getOrderVoucherSummary(order: OrderWithVoucherItems) {
  const orderItems = sortOrderItems(order.order_items);
  if (orderItems.length === 0) {
    return order.vouchers?.code || "Menunggu";
  }

  const fulfilledCount = orderItems.filter((item) => Boolean(item.voucher_id)).length;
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

export function PurchasesClient({
  initialPage,
  initialTotalCount,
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
  const [selectedOrder, setSelectedOrder] = useState<OrderWithVoucherItems | null>(
    null,
  );
  const [deleteMode, setDeleteMode] = useState<DeleteMode>(null);
  const [pendingDeleteOrder, setPendingDeleteOrder] =
    useState<OrderWithVoucherItems | null>(null);
  const [pendingCompleteOrder, setPendingCompleteOrder] =
    useState<OrderWithVoucherItems | null>(null);
  const [delivery, setDelivery] = useState<{
    orderId: string | null;
    state: "idle" | "loading" | "ready" | "failed";
    vouchers: VoucherDeliveryOverview[];
  }>({ orderId: null, state: "idle", vouchers: [] });
  const [deliveryReload, setDeliveryReload] = useState(0);
  const [resendTarget, setResendTarget] = useState<VoucherDeliveryOverview | null>(null);
  const selectedOrderId = selectedOrder?.id ?? null;
  const selectedOrderPaid = selectedOrder?.payment_status === "COMPLETED";

  useEffect(() => {
    if (!selectedOrderId || !selectedOrderPaid) {
      return;
    }
    let cancelled = false;
    setDelivery((current) => ({
      orderId: selectedOrderId,
      state: "loading",
      vouchers: current.orderId === selectedOrderId ? current.vouchers : [],
    }));
    getVoucherDeliveryOverview(selectedOrderId)
      .then((result) => {
        if (cancelled) return;
        setDelivery(
          result.status === "ok"
            ? { orderId: selectedOrderId, state: "ready", vouchers: result.vouchers }
            : { orderId: selectedOrderId, state: "failed", vouchers: [] },
        );
      })
      .catch(() => {
        if (!cancelled) {
          setDelivery({ orderId: selectedOrderId, state: "failed", vouchers: [] });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedOrderId, selectedOrderPaid, deliveryReload]);

  const showDelivery = canResendVoucher && selectedOrderPaid;
  const deliveryFor = (voucherId: string | null | undefined) =>
    voucherId && delivery.orderId === selectedOrderId
      ? delivery.vouchers.find((entry) => entry.voucherId === voucherId) ?? null
      : null;
  const deliveryLoading =
    delivery.orderId !== selectedOrderId || delivery.state === "loading" || delivery.state === "idle";

  useEffect(() => {
    if (focusedOrder) {
      setSelectedOrder(focusedOrder);
    }
  }, [focusedOrder]);

  const isClearingAll = isDeletePending && deleteMode === "all";
  const deletingOrderId =
    isDeletePending && deleteMode === "single" ? pendingDeleteOrder?.id : null;

  const closeDeleteDialog = () => {
    if (isDeletePending) {
      return;
    }

    setDeleteMode(null);
    setPendingDeleteOrder(null);
  };

  const handleUpdateOrderStatus = (orderId: string, newStatus: PaymentStatus) => {
    if (isUpdatingStatus || isDeletePending) {
      return;
    }

    startStatusTransition(async () => {
      applyOptimisticUpdate({ type: "status", id: orderId, status: newStatus });

      try {
        const success = await updateOrderStatus(orderId, newStatus);
        if (!success) {
          throw new Error("Failed to update status");
        }
        showToast("Status pembayaran diperbarui.", "success");
      } catch (error) {
        console.error("Failed to update order status:", error);
        showToast("Gagal memperbarui status pembayaran.", "error");
      }
    });
  };

  const handleDeleteOrder = () => {
    if (!pendingDeleteOrder || isDeletePending) {
      return;
    }

    const orderId = pendingDeleteOrder.id;

    startDeleteTransition(async () => {
      applyOptimisticUpdate({ type: "delete", id: orderId });

      try {
        const result = await deleteOrderHard(orderId);

        if (!result.success) {
          showToast(result.message, "error");
          return;
        }

        setSelectedOrder((current) => (current?.id === orderId ? null : current));
        showToast(result.message, "success");
        setDeleteMode(null);
        setPendingDeleteOrder(null);
      } catch (error) {
        console.error("Failed to hard delete purchase:", error);
        showToast("Gagal menghapus penjualan secara permanen.", "error");
      }
    });
  };

  const handleClearAllOrders = () => {
    if (isDeletePending) {
      return;
    }

    startDeleteTransition(async () => {
      applyOptimisticUpdate({ type: "clear" });

      try {
        const result = await clearAllOrdersHard();

        if (!result.success) {
          showToast(result.message, "error");
          return;
        }

        setSelectedOrder(null);
        showToast(result.message, "success");
        setDeleteMode(null);
        setPendingDeleteOrder(null);
      } catch (error) {
        console.error("Failed to clear purchases:", error);
        showToast("Gagal menghapus semua penjualan secara permanen.", "error");
      }
    });
  };

  const isDeleteDialogOpen = deleteMode !== null;
  const isDeleteBusy = isDeletePending;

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
                      const voucherQuery = voucherLabel.startsWith("KSP-")
                        ? voucherLabel
                        : "";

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
                            {voucherQuery ? (
                              <Link
                                href={`/admin/vouchers?query=${encodeURIComponent(voucherQuery)}`}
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
                                {canUpdatePaymentStatus &&
                                order.payment_status === "PENDING" ? (
                                  <DropdownMenuItem
                                    onSelect={() => setPendingCompleteOrder(order)}
                                  >
                                    <CheckCheck />
                                    Tandai lunas
                                  </DropdownMenuItem>
                                ) : null}
                                {canDeletePurchases ? (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                      variant="destructive"
                                      onSelect={() => {
                                        setPendingDeleteOrder(order);
                                        setDeleteMode("single");
                                      }}
                                    >
                                      <Trash2 />
                                      Hapus
                                    </DropdownMenuItem>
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
            {canDeletePurchases ? (
              <div className="border-t border-border px-4 py-3">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setPendingDeleteOrder(null);
                    setDeleteMode("all");
                  }}
                  disabled={
                    initialTotalCount === 0 ||
                    isDeleteBusy ||
                    isUpdatingStatus
                  }
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                >
                  {isClearingAll ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Trash2 className="size-4" />
                  )}
                  Hapus semua penjualan
                </Button>
              </div>
            ) : null}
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
                      {selectedOrder.order_items.length || 1}
                    </span>
                  </div>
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
                    <Badge
                      variant={getStatusBadgeVariant(
                        selectedOrder.payment_status,
                      )}
                    >
                      {PAYMENT_STATUS_LABELS[selectedOrder.payment_status]}
                    </Badge>
                  </div>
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
                        </div>
                        <div className="text-right">
                          <p className="font-medium">{formatCurrency(item.unit_price)}</p>
                          <p className="font-mono text-xs text-muted-foreground">
                            {item.vouchers?.code || "Menunggu"}
                          </p>
                        </div>
                      </div>
                      {showDelivery ? (
                        <VoucherDeliveryStatus
                          overview={deliveryFor(item.voucher_id)}
                          loading={deliveryLoading}
                          failed={delivery.state === "failed"}
                          onResend={setResendTarget}
                        />
                      ) : null}
                    </div>
                  ))}

                  {selectedOrder.order_items.length === 0 ? (
                    <div>
                      <p className="text-sm text-muted-foreground">
                        Pesanan ini memakai format lama dengan satu voucher.
                      </p>
                      {showDelivery ? (
                        <VoucherDeliveryStatus
                          overview={deliveryFor(selectedOrder.vouchers?.id)}
                          loading={deliveryLoading}
                          failed={delivery.state === "failed"}
                          onResend={setResendTarget}
                        />
                      ) : null}
                    </div>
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

              <div className="text-xs text-muted-foreground">
                <p>
                  Dibuat:{" "}
                  {new Date(selectedOrder.created_at).toLocaleString("id-ID")}
                </p>
              </div>

              <DialogFooter>
                <Button
                  variant="outline"
                  onClick={() => setSelectedOrder(null)}
                >
                  Tutup
                </Button>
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
              Status pembayaran {pendingCompleteOrder?.customer_name} menjadi lunas.
              Lakukan ini hanya jika pembayaran sudah diterima.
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
        open={isDeleteDialogOpen}
        onOpenChange={(open) => !open && closeDeleteDialog()}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                <AlertTriangle className="size-5" />
              </div>
              <div className="space-y-1 text-left">
                <DialogTitle>
                  {deleteMode === "all"
                    ? "Hapus semua penjualan?"
                    : "Hapus penjualan permanen?"}
                </DialogTitle>
                <DialogDescription className="text-left">
                  {deleteMode === "all"
                    ? "Semua penjualan, voucher terkait, ulasan, dan riwayat webhook akan terhapus. Tindakan ini tidak bisa dibatalkan."
                    : "Penjualan ini beserta voucher, ulasan, dan riwayat webhook terkait akan terhapus. Tindakan ini tidak bisa dibatalkan."}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          {deleteMode === "single" && pendingDeleteOrder ? (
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

          {deleteMode === "all" ? (
            <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-sm text-muted-foreground">
              {initialTotalCount} pembelian akan dihapus permanen.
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
              onClick={
                deleteMode === "all" ? handleClearAllOrders : handleDeleteOrder
              }
              disabled={isDeleteBusy}
              className={cn(
                deleteMode === "all" ? "min-w-[170px]" : "min-w-[160px]",
              )}
            >
              {isDeleteBusy ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Trash2 className="size-4" />
              )}
              {deleteMode === "all"
                ? "Hapus semua permanen"
                : "Hapus permanen"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
