"use client";

import { startTransition, useOptimistic, useState } from "react";
import { BadgePercent, Edit2, Loader2, Plus } from "lucide-react";
import {
  AdminEmptyState,
  AdminPageBody,
  AdminPageIntro,
  AdminStatButton,
  AdminSurface,
} from "@/components/admin/admin-page";
import { PromotionForm } from "@/components/admin/catalog/promotion-form";
import { DashboardHeader } from "@/components/admin/dashboard-header";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/context/ToastContext";
import { setPromotionActiveState } from "@/lib/actions/promotions";
import { discountPercent, formatJakartaDateTime, PROMOTION_STATUS_LABELS } from "@/lib/catalog/promotions";
import type { AdminPromotion, PromotionService, PromotionStatus } from "@/lib/catalog/types";
import { cn } from "@/lib/utils";

interface PromotionsClientProps {
  promotions: AdminPromotion[];
  services: PromotionService[];
}

type PromotionRow = AdminPromotion & { isSyncing?: boolean };

const STATUSES: PromotionStatus[] = ["running", "scheduled", "ended", "inactive"];

const STATUS_CLASS: Record<PromotionStatus, string> = {
  running: "bg-primary text-primary-foreground",
  scheduled: "bg-primary/10 text-primary",
  ended: "bg-muted text-muted-foreground",
  inactive: "bg-muted text-muted-foreground",
};

function discountRange(promotion: AdminPromotion, basePrices: Map<string, number>) {
  const percents = promotion.prices.flatMap((p) => {
    const base = basePrices.get(p.service_id);
    return base && p.sale_price < base ? [discountPercent(base, p.sale_price)] : [];
  });
  if (percents.length === 0) return "-";
  const low = Math.min(...percents);
  const high = Math.max(...percents);
  return low === high ? `${low}%` : `${low}-${high}%`;
}

export function PromotionsClient({ promotions, services }: PromotionsClientProps) {
  const { showToast } = useToast();
  // Rows come from server props; every action revalidates /admin/promotions.
  const [rows, markSyncing] = useOptimistic<PromotionRow[], string>(promotions, (current, id) =>
    current.map((row) => (row.id === id ? { ...row, isSyncing: true } : row))
  );
  const [filter, setFilter] = useState<PromotionStatus | null>(null);
  const [editing, setEditing] = useState<{ promotion: AdminPromotion | null } | null>(null);

  const basePrices = new Map(services.map((s) => [s.id, s.base_price]));
  const visible = filter ? rows.filter((row) => row.status === filter) : rows;

  const toggle = (promotion: AdminPromotion) => {
    const next = !promotion.is_active;
    startTransition(async () => {
      markSyncing(promotion.id);
      try {
        const result = await setPromotionActiveState(promotion.id, next);
        if (!result.ok) showToast(result.error, "error");
        else showToast(next ? "Promosi diaktifkan." : "Promosi dinonaktifkan.", "success");
      } catch {
        showToast("Gagal mengubah status promosi.", "error");
      }
    });
  };

  return (
    <main aria-labelledby="promotions-page-title" className="contents">
      <DashboardHeader title="Promosi" showActions={false} />
      <AdminPageBody>
        <AdminPageIntro
          title="Kelola promosi harga"
          titleId="promotions-page-title"
          description="Atur harga promo per layanan untuk periode tertentu. Jika beberapa promosi berjalan bersamaan, harga terendah yang dipakai."
        >
          <Button onClick={() => setEditing({ promotion: null })} className="min-h-11 w-full sm:w-auto">
            <Plus className="size-4" />
            Tambah Promosi
          </Button>
        </AdminPageIntro>

        {rows.length > 0 ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {STATUSES.map((status) => (
              <AdminStatButton
                key={status}
                label={PROMOTION_STATUS_LABELS[status]}
                value={rows.filter((row) => row.status === status).length}
                active={filter === status}
                onClick={() => setFilter(filter === status ? null : status)}
              />
            ))}
          </div>
        ) : null}

        <AdminSurface padded={false}>
          {visible.length === 0 ? (
            <AdminEmptyState
              icon={<BadgePercent className="size-5" />}
              title={filter ? "Tidak ada promosi dengan status ini" : "Belum ada promosi"}
              description={
                filter
                  ? "Klik lagi status yang dipilih untuk melihat semua promosi."
                  : "Buat promosi pertama untuk memberi harga khusus pada layanan."
              }
            />
          ) : (
            <Table className="block md:table">
              <TableHeader className="hidden md:table-header-group">
                <TableRow>
                  <TableHead>Promosi</TableHead>
                  <TableHead>Periode</TableHead>
                  <TableHead>Layanan</TableHead>
                  <TableHead>Diskon</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="block md:table-row-group">
                {visible.map((row) => (
                  <TableRow key={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4 md:table-row md:p-0">
                    <TableCell className="min-w-40 flex-1 whitespace-normal p-0 font-medium text-foreground md:p-2">
                      {row.name}
                    </TableCell>
                    <TableCell className="order-1 w-full whitespace-normal p-0 text-sm text-muted-foreground md:w-auto md:whitespace-nowrap md:p-2">
                      <span className="block">{formatJakartaDateTime(row.starts_at)}</span>
                      <span className="block">s/d {formatJakartaDateTime(row.ends_at)}</span>
                    </TableCell>
                    <TableCell className="order-2 p-0 text-sm tabular-nums md:p-2">
                      {row.prices.length}
                      <span className="md:hidden"> layanan</span>
                    </TableCell>
                    <TableCell className="order-2 p-0 text-sm tabular-nums md:p-2">
                      <span className="md:hidden">Diskon </span>
                      {discountRange(row, basePrices)}
                    </TableCell>
                    <TableCell className="p-0 md:p-2">
                      <span className={cn("rounded-full px-2 py-1 text-xs font-medium", STATUS_CLASS[row.status])}>
                        {PROMOTION_STATUS_LABELS[row.status]}
                      </span>
                    </TableCell>
                    <TableCell className="order-3 w-full p-0 md:w-auto md:p-2">
                      <div className="flex gap-2 md:justify-end">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Ubah ${row.name}`}
                          disabled={row.isSyncing}
                          onClick={() => setEditing({ promotion: row })}
                        >
                          <Edit2 className="size-4" />
                          Ubah
                        </Button>
                        {row.status === "ended" ? null : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`${row.is_active ? "Nonaktifkan" : "Aktifkan"} ${row.name}`}
                            disabled={row.isSyncing}
                            onClick={() => toggle(row)}
                          >
                            {row.isSyncing ? <Loader2 className="size-4 animate-spin" /> : null}
                            {row.is_active ? "Nonaktifkan" : "Aktifkan"}
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </AdminSurface>
      </AdminPageBody>

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[90vh] w-[calc(100vw-1.5rem)] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="font-sans text-xl font-semibold">
              {editing?.promotion ? "Ubah Promosi" : "Tambah Promosi"}
            </DialogTitle>
            <DialogDescription>Semua waktu memakai Waktu Indonesia Barat (WIB).</DialogDescription>
          </DialogHeader>
          {editing ? (
            <PromotionForm
              promotion={editing.promotion}
              services={services}
              onDone={() => setEditing(null)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </main>
  );
}
