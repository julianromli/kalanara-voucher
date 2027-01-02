"use client";

import { useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Ticket01Icon,
  Search01Icon,
  FilterIcon,
  Tick02Icon,
  AlertCircleIcon,
  Loading03Icon,
  CalendarAdd01Icon,
  Cancel01Icon,
  QrCode01Icon,
  Copy01Icon,
} from "@hugeicons/core-free-icons";
import {
  Archive,
  ArchiveRestore,
  Ban,
  CalendarPlus,
  QrCode,
} from "lucide-react";
import { useToast } from "@/context/ToastContext";
import { formatCurrency } from "@/lib/constants";
import { formatVoucherExpiryDate } from "@/lib/format-date";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { DashboardHeader } from "@/components/admin/dashboard-header";
import {
  redeemVoucher,
  extendVoucher,
  setVoucherArchived,
  voidVoucher,
} from "@/lib/actions/vouchers";
import {
  VoucherDetailDialog,
  VoucherSessionPicker,
  VoucherStatusBadge,
  voucherOrderPath,
} from "@/components/admin/voucher-detail-dialog";
import {
  isBundle,
  REASON_MAX_LENGTH,
  sessionProgress,
  type AdminActionResult,
  type VoucherAdminListRow,
  type VoucherAdminSummary,
} from "@/lib/vouchers/admin";
import { VOUCHER_STATUS_LABELS, voucherStatus } from "@/lib/vouchers/status";
import { AdminListPagination } from "@/components/admin/admin-list-pagination";
import {
  AdminEmptyState,
  AdminFilterBar,
  AdminPageBody,
  AdminPageIntro,
  AdminStatButton,
  AdminSurface,
} from "@/components/admin/admin-page";
import { AdminRowOverflowMenu } from "@/components/admin/admin-row-overflow-menu";
import type { AdminPage } from "@/lib/actions/admin-pagination";
import { useAdminListUrl } from "@/hooks/use-admin-list-url";
import { cn } from "@/lib/utils";

interface VouchersClientProps {
  initialPage: AdminPage<VoucherAdminListRow>;
  initialSummary: VoucherAdminSummary;
}

const EXTEND_DAYS_SELECT_ID = "voucher-extend-days";
const VOID_REASON_ID = "voucher-void-reason";

type VoucherAction = "redeem" | "extend" | "void";

type VoucherRow = VoucherAdminListRow & { isSyncing?: boolean };

type OptimisticVoucherUpdate =
  | { type: "redeem" | "void"; id: string }
  | { type: "extend"; id: string; days: number }
  | { type: "archive"; id: string };

function applyOptimisticVoucherUpdate(
  rows: VoucherRow[],
  update: OptimisticVoucherUpdate,
): VoucherRow[] {
  if (update.type === "archive") {
    return rows.filter((voucher) => voucher.id !== update.id);
  }

  return rows.map((voucher) => {
    if (voucher.id !== update.id) return voucher;

    const next: VoucherRow = { ...voucher, isSyncing: true };
    if (update.type === "redeem") {
      next.redeemed_session_count = Math.min(
        voucher.session_count,
        voucher.redeemed_session_count + 1,
      );
      next.is_redeemed = next.redeemed_session_count === voucher.session_count;
    } else if (update.type === "extend") {
      next.expiry_date = new Date(
        new Date(voucher.expiry_date).getTime() + update.days * 86_400_000,
      ).toISOString();
    } else {
      next.voided_at = new Date().toISOString();
    }
    next.status = voucherStatus(next);
    return next;
  });
}

export function VouchersClient({
  initialPage,
  initialSummary,
}: VouchersClientProps) {
  const { showToast } = useToast();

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

  // Rows come from the server page. Mutations apply an optimistic update inside
  // a transition; the voucher actions revalidate /admin/vouchers, so fresh rows
  // replace the optimistic ones in that same transition, and a failure simply
  // lets the optimistic update fall away.
  const [vouchers, applyOptimisticUpdate] = useOptimistic<
    VoucherRow[],
    OptimisticVoucherUpdate
  >(initialPage.rows, applyOptimisticVoucherUpdate);
  const [isProcessing, startActionTransition] = useTransition();
  const [isArchiving, startArchiveTransition] = useTransition();

  // Action states
  const [selectedVoucher, setSelectedVoucher] =
    useState<VoucherAdminListRow | null>(null);
  const [actionType, setActionType] = useState<VoucherAction | null>(null);
  const [detailVoucher, setDetailVoucher] =
    useState<VoucherAdminListRow | null>(null);
  const [pendingArchiveVoucher, setPendingArchiveVoucher] =
    useState<VoucherAdminListRow | null>(null);
  const [extendDays, setExtendDays] = useState(30);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const openActionDialog = (
    voucher: VoucherAdminListRow,
    action: VoucherAction,
    chosenSessionId: string | null = null,
  ) => {
    setDetailVoucher(null);
    setSelectedVoucher(voucher);
    setActionType(action);
    setExtendDays(30);
    setSessionId(chosenSessionId);
    setVoidReason("");
  };

  // An action started from the detail view returns there afterwards.
  const [returnToDetail, setReturnToDetail] = useState(false);

  const closeActionDialog = (next?: VoucherAdminListRow) => {
    if (returnToDetail && selectedVoucher) {
      setDetailVoucher(next ?? selectedVoucher);
    }
    setReturnToDetail(false);
    setSelectedVoucher(null);
    setActionType(null);
  };

  const closeArchiveDialog = () => {
    if (isArchiving) {
      return;
    }

    setPendingArchiveVoucher(null);
  };

  const needsSession =
    actionType === "redeem" && selectedVoucher !== null && isBundle(selectedVoucher);

  const runVoucherAction = (
    voucher: VoucherAdminListRow,
    action: VoucherAction,
  ): Promise<AdminActionResult> => {
    switch (action) {
      case "redeem":
        return sessionId
          ? redeemVoucher(voucher.code, sessionId)
          : redeemVoucher(voucher.code);
      case "extend":
        return extendVoucher(voucher.id, extendDays);
      case "void":
        return voidVoucher(voucher.id, voidReason.trim() || undefined);
    }
  };

  const handleAction = () => {
    if (!selectedVoucher || !actionType) return;
    if (needsSession && !sessionId) return;

    const voucher = selectedVoucher;
    const action = actionType;
    let next: VoucherAdminListRow = voucher;

    startActionTransition(async () => {
      applyOptimisticUpdate(
        action === "extend"
          ? { type: "extend", id: voucher.id, days: extendDays }
          : { type: action, id: voucher.id },
      );

      try {
        const result = await runVoucherAction(voucher, action);
        if (result.success && action === "redeem") {
          [next] = applyOptimisticVoucherUpdate([voucher], { type: "redeem", id: voucher.id });
        }
        showToast(
          result.message || "Terjadi kesalahan.",
          result.success ? "success" : "error",
        );
      } catch {
        showToast("Terjadi kesalahan.", "error");
      } finally {
        closeActionDialog(next);
      }
    });
  };

  const handleArchive = () => {
    if (!pendingArchiveVoucher || isArchiving) {
      return;
    }
    const voucher = pendingArchiveVoucher;
    const archived = !voucher.archived_at;

    startArchiveTransition(async () => {
      applyOptimisticUpdate({ type: "archive", id: voucher.id });

      try {
        const result = await setVoucherArchived(voucher.id, archived);

        if (!result.success) {
          showToast(result.message, "error");
          return;
        }

        showToast(result.message, "success");
        setPendingArchiveVoucher(null);
      } catch {
        showToast(
          archived
            ? "Gagal mengarsipkan voucher."
            : "Gagal mengeluarkan voucher dari arsip.",
          "error",
        );
      }
    });
  };

  const stats = {
    ...initialSummary,
    total:
      initialSummary.active +
      initialSummary.redeemed +
      initialSummary.expired +
      initialSummary.voided,
  };
  const isUnarchiving = Boolean(pendingArchiveVoucher?.archived_at);

  return (
    <>
      <DashboardHeader title="Voucher" showActions={false} />
      <AdminPageBody>
        <AdminPageIntro description="Pantau status, perpanjang masa berlaku, tukarkan, batalkan, atau arsipkan voucher." />

        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
          <AdminStatButton
            label="Total"
            value={stats.total}
            active={statusFilter === "ALL"}
            onClick={() => setStatusFilter("ALL")}
          />
          <AdminStatButton
            label="Aktif"
            value={stats.active}
            active={statusFilter === "ACTIVE"}
            onClick={() => setStatusFilter("ACTIVE")}
          />
          <AdminStatButton
            label={VOUCHER_STATUS_LABELS.REDEEMED}
            value={stats.redeemed}
            active={statusFilter === "REDEEMED"}
            onClick={() => setStatusFilter("REDEEMED")}
          />
          <AdminStatButton
            label="Kedaluwarsa"
            value={stats.expired}
            active={statusFilter === "EXPIRED"}
            onClick={() => setStatusFilter("EXPIRED")}
            tone="danger"
          />
          <AdminStatButton
            label="Dibatalkan"
            value={stats.voided}
            active={statusFilter === "VOIDED"}
            onClick={() => setStatusFilter("VOIDED")}
          />
          <AdminStatButton
            label="Arsip"
            value={stats.archived}
            active={statusFilter === "ARCHIVED"}
            onClick={() => setStatusFilter("ARCHIVED")}
          />
        </div>

        <AdminSurface>
          <AdminFilterBar>
            <div className="relative flex-1">
              <HugeiconsIcon
                icon={Search01Icon}
                size={18}
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                placeholder="Cari kode, penerima, email, atau layanan"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10"
              />
            </div>
            <Select
              value={statusFilter}
              onValueChange={setStatusFilter}
            >
              <SelectTrigger className="w-full md:w-[180px]">
                <HugeiconsIcon icon={FilterIcon} size={16} className="mr-2" />
                <SelectValue placeholder="Semua status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Semua status</SelectItem>
                <SelectItem value="ACTIVE">Aktif</SelectItem>
                <SelectItem value="REDEEMED">{VOUCHER_STATUS_LABELS.REDEEMED}</SelectItem>
                <SelectItem value="EXPIRED">Kedaluwarsa</SelectItem>
                <SelectItem value="VOIDED">Dibatalkan</SelectItem>
                <SelectItem value="ARCHIVED">Arsip</SelectItem>
              </SelectContent>
            </Select>
          </AdminFilterBar>
        </AdminSurface>

        {vouchers.length === 0 ? (
          <AdminSurface padded={false} busy={isListPending}>
            <AdminEmptyState
              icon={<HugeiconsIcon icon={Ticket01Icon} size={22} />}
              title="Tidak ada voucher"
              description={
                searchQuery || statusFilter !== "ALL"
                  ? "Coba kata atau status lain."
                  : "Voucher muncul setelah ada pembelian."
              }
            />
            <AdminListPagination
              itemLabel="voucher"
              page={initialPage.page}
              totalCount={initialPage.totalCount}
              totalPages={initialPage.totalPages}
              onPageChange={setPage}
              disabled={isListPending}
            />
          </AdminSurface>
        ) : (
          <AdminSurface padded={false} busy={isListPending}>
            <div className="space-y-3 p-4 md:hidden">
              {vouchers.map((voucher) => {
                const status = voucher.status;
                return (
                  <article key={voucher.id} className="rounded-xl border border-border p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <Link
                          href={voucherOrderPath(voucher)}
                          className="font-mono text-sm font-medium text-foreground hover:underline"
                        >
                          {voucher.code}
                        </Link>
                        <p className="mt-1 font-medium">{voucher.service_name}</p>
                        <p className="text-sm text-muted-foreground">{voucher.recipient_name}</p>
                        {isBundle(voucher) ? (
                          <p className="mt-1 text-sm tabular-nums">
                            {sessionProgress(voucher.redeemed_session_count, voucher.session_count)}
                          </p>
                        ) : null}
                      </div>
                      <VoucherStatusBadge status={status} />
                    </div>
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                      <p className="text-sm font-medium tabular-nums">{formatCurrency(voucher.amount)}</p>
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" size="sm" variant="outline" className="min-h-11" onClick={() => setDetailVoucher(voucher)}>
                          Detail
                        </Button>
                        {status === "ACTIVE" && !voucher.archived_at ? (
                          <Button type="button" size="sm" className="min-h-11" onClick={() => openActionDialog(voucher, "redeem")}>
                            Tukarkan
                          </Button>
                        ) : null}
                        {status !== "ACTIVE" || voucher.archived_at ? (
                          <Button type="button" size="sm" variant="ghost" className="min-h-11" disabled={isArchiving} onClick={() => setPendingArchiveVoucher(voucher)}>
                            {voucher.archived_at ? "Keluarkan dari arsip" : "Arsipkan"}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-border bg-muted/40">
                    <th className="text-left p-4 text-sm font-medium text-muted-foreground">
                      Kode
                    </th>
                    <th className="text-left p-4 text-sm font-medium text-muted-foreground">
                      Layanan
                    </th>
                    <th className="text-left p-4 text-sm font-medium text-muted-foreground">
                      Penerima
                    </th>
                    <th className="text-left p-4 text-sm font-medium text-muted-foreground">
                      Nilai
                    </th>
                    <th className="text-left p-4 text-sm font-medium text-muted-foreground">
                      Berlaku
                    </th>
                    <th className="text-left p-4 text-sm font-medium text-muted-foreground">
                      Status
                    </th>
                    <th className="text-right p-4 text-sm font-medium text-muted-foreground">
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {vouchers.map((voucher) => {
                    const isOptimistic = Boolean(voucher.isSyncing);
                    const status = voucher.status;
                    const isArchiveBusy =
                      isArchiving && pendingArchiveVoucher?.id === voucher.id;
                    const isActionBusy =
                      isOptimistic ||
                      isArchiveBusy ||
                      (isProcessing && selectedVoucher?.id === voucher.id);

                    return (
                      <tr
                        key={voucher.id}
                        className={cn(
                          "transition-colors row-hover-lift",
                          isOptimistic && "opacity-70 saturate-50",
                        )}
                      >
                        <td className="p-4">
                          <div className="flex items-center gap-2">
                            <Link
                              href={voucherOrderPath(voucher)}
                              className="rounded bg-muted px-2 py-1 font-mono text-sm text-foreground hover:underline"
                            >
                              {voucher.code}
                            </Link>
                            <button
                              type="button"
                              onClick={() => handleCopyCode(voucher.code)}
                              className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                              aria-label={`Salin kode voucher ${voucher.code}`}
                            >
                              {copiedCode === voucher.code ? (
                                <HugeiconsIcon
                                  icon={Tick02Icon}
                                  size={14}
                                  className="text-success"
                                />
                              ) : (
                                <HugeiconsIcon icon={Copy01Icon} size={14} />
                              )}
                            </button>
                          </div>
                        </td>
                        <td className="p-4">
                          <p className="text-foreground font-medium">
                            {voucher.service_name}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {voucher.service_duration} menit
                          </p>
                        </td>
                        <td className="p-4">
                          <p className="text-foreground">
                            {voucher.recipient_name}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {voucher.recipient_email}
                          </p>
                        </td>
                        <td className="p-4 font-medium text-foreground tabular-nums">
                          {formatCurrency(voucher.amount)}
                        </td>
                        <td className="p-4">
                          <p className="text-muted-foreground">
                            {formatVoucherExpiryDate(voucher.expiry_date)}
                            <span className="mt-1 block text-xs text-muted-foreground">
                              {(() => {
                                const days = Math.ceil(
                                  (new Date(voucher.expiry_date).getTime() - Date.now()) /
                                    86_400_000,
                                );
                                if (days < 0) return "Sudah lewat";
                                if (days === 0) return "Hari ini";
                                return `${days} hari lagi`;
                              })()}
                            </span>
                          </p>
                        </td>
                        <td className="p-4">
                          <VoucherStatusBadge status={status} />
                          {isBundle(voucher) ? (
                            <span className="mt-1 block text-xs text-muted-foreground tabular-nums">
                              {sessionProgress(voucher.redeemed_session_count, voucher.session_count)}
                            </span>
                          ) : null}
                          {isOptimistic && (
                            <span className="ml-2 inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                              <HugeiconsIcon
                                icon={Loading03Icon}
                                size={12}
                                className="animate-spin"
                              />
                              Menyinkronkan
                            </span>
                          )}
                        </td>
                        <td className="p-4">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              aria-label={`Detail ${voucher.code}`}
                              disabled={isActionBusy}
                              onClick={() => setDetailVoucher(voucher)}
                            >
                              Detail
                            </Button>
                            <AdminRowOverflowMenu
                              label={`Buka aksi untuk ${voucher.code}`}
                              busy={isArchiveBusy}
                              disabled={isActionBusy}
                            >
                                  {status === "ACTIVE" && !voucher.archived_at ? (
                                    <>
                                      <DropdownMenuItem
                                        onSelect={() =>
                                          openActionDialog(voucher, "redeem")
                                        }
                                      >
                                        <QrCode />
                                        Tukarkan
                                      </DropdownMenuItem>
                                      <DropdownMenuItem
                                        onSelect={() =>
                                          openActionDialog(voucher, "extend")
                                        }
                                      >
                                        <CalendarPlus />
                                        Perpanjang
                                      </DropdownMenuItem>
                                      <DropdownMenuItem
                                        variant="destructive"
                                        onSelect={() =>
                                          openActionDialog(voucher, "void")
                                        }
                                      >
                                        <Ban />
                                        Batalkan
                                      </DropdownMenuItem>
                                    </>
                                  ) : (
                                    <DropdownMenuItem
                                      onSelect={() =>
                                        setPendingArchiveVoucher(voucher)
                                      }
                                    >
                                      {voucher.archived_at ? <ArchiveRestore /> : <Archive />}
                                      {voucher.archived_at ? "Keluarkan dari arsip" : "Arsipkan"}
                                    </DropdownMenuItem>
                                  )}
                            </AdminRowOverflowMenu>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <AdminListPagination
              itemLabel="voucher"
              page={initialPage.page}
              totalCount={initialPage.totalCount}
              totalPages={initialPage.totalPages}
              onPageChange={setPage}
              disabled={isListPending}
            />
          </AdminSurface>
        )}
      </AdminPageBody>

      <VoucherDetailDialog
        voucher={
          detailVoucher &&
          (initialPage.rows.find((row) => row.id === detailVoucher.id) ?? detailVoucher)
        }
        onClose={() => setDetailVoucher(null)}
        onRedeem={(voucher, chosen) => {
          openActionDialog(voucher, "redeem", chosen ?? null);
          setReturnToDetail(true);
        }}
      />

      {/* Action Confirmation Dialog */}
      <Dialog open={!!actionType} onOpenChange={() => closeActionDialog()}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-sans font-semibold text-xl flex items-center gap-2">
              {actionType === "redeem" && (
                <>
                  <HugeiconsIcon
                    icon={QrCode01Icon}
                    size={20}
                    className="text-primary"
                  />
                  Tukarkan voucher
                </>
              )}
              {actionType === "extend" && (
                <>
                  <HugeiconsIcon
                    icon={CalendarAdd01Icon}
                    size={20}
                    className="text-primary"
                  />
                  Perpanjang voucher
                </>
              )}
              {actionType === "void" && (
                <>
                  <HugeiconsIcon
                    icon={Cancel01Icon}
                    size={20}
                    className="text-destructive"
                  />
                  Batalkan voucher
                </>
              )}
            </DialogTitle>
            <DialogDescription>
              {actionType === "redeem" &&
                (needsSession
                  ? "Tandai satu sesi sudah dipakai. Tindakan ini tidak bisa dibatalkan."
                  : "Tandai voucher ini sudah dipakai. Tindakan ini tidak bisa dibatalkan.")}
              {actionType === "extend" &&
                "Perpanjang tanggal berlaku voucher ini."}
              {actionType === "void" &&
                "Batalkan voucher ini. Voucher langsung tidak berlaku dan tidak bisa dipakai."}
            </DialogDescription>
          </DialogHeader>

          {selectedVoucher && (
            <div className="py-4">
              <div className="bg-muted rounded-xl p-4 mb-4">
                <div className="flex items-center justify-between mb-2">
                  <code className="font-mono font-bold text-foreground">
                    {selectedVoucher.code}
                  </code>
                  <span className="text-sm font-medium text-muted-foreground">
                    {formatCurrency(selectedVoucher.amount)}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">
                  {selectedVoucher.service_name} •{" "}
                  {selectedVoucher.recipient_name}
                </p>
                {isBundle(selectedVoucher) ? (
                  <p className="mt-1 text-sm text-muted-foreground tabular-nums">
                    {sessionProgress(
                      selectedVoucher.redeemed_session_count,
                      selectedVoucher.session_count,
                    )}{" "}
                    terpakai
                  </p>
                ) : null}
              </div>

              {needsSession && (
                <VoucherSessionPicker
                  voucherId={selectedVoucher.id}
                  value={sessionId}
                  onChange={setSessionId}
                  disabled={isProcessing}
                />
              )}

              {actionType === "extend" && (
                <div className="space-y-3">
                  <label
                    htmlFor={EXTEND_DAYS_SELECT_ID}
                    className="block text-sm text-muted-foreground"
                  >
                    Tambah hari berlaku
                  </label>
                  <Select
                    value={String(extendDays)}
                    onValueChange={(v) => setExtendDays(Number(v))}
                  >
                    <SelectTrigger id={EXTEND_DAYS_SELECT_ID}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="7">7 hari</SelectItem>
                      <SelectItem value="14">14 hari</SelectItem>
                      <SelectItem value="30">30 hari</SelectItem>
                      <SelectItem value="60">60 hari</SelectItem>
                      <SelectItem value="90">90 hari</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    Berlaku sampai:{" "}
                    {formatVoucherExpiryDate(
                      new Date(
                        new Date(selectedVoucher.expiry_date).getTime() +
                          extendDays * 24 * 60 * 60 * 1000,
                      )
                    )}
                  </p>
                </div>
              )}

              {actionType === "void" && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <label
                      htmlFor={VOID_REASON_ID}
                      className="block text-sm text-muted-foreground"
                    >
                      Alasan (opsional)
                    </label>
                    <Textarea
                      id={VOID_REASON_ID}
                      value={voidReason}
                      maxLength={REASON_MAX_LENGTH}
                      onChange={(event) => setVoidReason(event.target.value)}
                      disabled={isProcessing}
                    />
                  </div>
                  <div className="flex items-start gap-3 p-3 bg-destructive/10 rounded-lg border border-destructive/30">
                    <HugeiconsIcon
                      icon={AlertCircleIcon}
                      size={20}
                      className="text-destructive shrink-0 mt-0.5"
                    />
                    <p className="text-sm text-destructive">
                      Tindakan ini tidak bisa dibatalkan.{" "}
                      {isBundle(selectedVoucher)
                        ? "Sesi yang tersisa tidak bisa dipakai lagi."
                        : "Voucher tidak bisa dipakai lagi."}
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex gap-3 justify-end pt-4 border-t border-border">
            <Button
              variant="outline"
              onClick={() => closeActionDialog()}
              disabled={isProcessing}
            >
              Batal
            </Button>
            <Button
              onClick={handleAction}
              disabled={isProcessing || (needsSession && !sessionId)}
              className={
                actionType === "void"
                  ? "bg-destructive hover:bg-destructive/90"
                  : "bg-primary hover:bg-primary/90"
              }
            >
              {isProcessing ? (
                <HugeiconsIcon
                  icon={Loading03Icon}
                  size={16}
                  className="mr-1 animate-spin"
                />
              ) : null}
              {actionType === "redeem" && "Ya, tukarkan"}
              {actionType === "extend" && "Perpanjang"}
              {actionType === "void" && "Batalkan voucher"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(pendingArchiveVoucher)}
        onOpenChange={(open) => !open && closeArchiveDialog()}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogMedia>
              {isUnarchiving ? <ArchiveRestore /> : <Archive />}
            </AlertDialogMedia>
            <AlertDialogTitle>
              {isUnarchiving ? "Keluarkan voucher dari arsip?" : "Arsipkan voucher?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {isUnarchiving
                ? "Voucher kembali tampil di daftar dan dihitung lagi di dasbor."
                : "Voucher disembunyikan dari daftar dan tidak dihitung di dasbor. Data dan riwayatnya tetap tersimpan di filter Arsip."}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {pendingArchiveVoucher ? (
            <div className="rounded-xl bg-muted p-4 text-sm">
              <p className="font-medium text-foreground">
                {pendingArchiveVoucher.recipient_name}
              </p>
              <p className="font-mono text-muted-foreground">
                {pendingArchiveVoucher.code}
              </p>
              <p className="mt-2 text-muted-foreground">
                {pendingArchiveVoucher.service_name} •{" "}
                {formatCurrency(pendingArchiveVoucher.amount)}
              </p>
            </div>
          ) : null}

          <AlertDialogFooter>
            <AlertDialogCancel disabled={isArchiving}>
              Batal
            </AlertDialogCancel>
            <Button
              disabled={isArchiving}
              onClick={handleArchive}
            >
              {isArchiving ? (
                <HugeiconsIcon
                  icon={Loading03Icon}
                  size={16}
                  className="animate-spin"
                />
              ) : null}
              {isUnarchiving ? "Keluarkan dari arsip" : "Arsipkan"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
