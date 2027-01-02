"use client";

import { HugeiconsIcon } from "@hugeicons/react";
import { ADMIN_SURFACE_CLASS } from "@/components/admin/admin-page";
import { cn } from "@/lib/utils";
import {
  Ticket01Icon,
  Clock01Icon,
  Tick02Icon,
  CancelCircleIcon,
  Cancel01Icon,
  StarIcon,
} from "@hugeicons/core-free-icons";

interface VoucherStats {
  active: number;
  redeemed: number;
  expired: number;
  voided?: number;
}

interface Review {
  id: string;
  rating: number;
  comment: string | null;
  customerName: string;
}

interface VoucherSummaryProps {
  stats: VoucherStats;
  reviews?: Review[];
  showReviews?: boolean;
}

export function VoucherSummary({
  stats,
  reviews = [],
  showReviews = true,
}: VoucherSummaryProps) {
  return (
    <div className="space-y-6">
      <div className={cn(ADMIN_SURFACE_CLASS, "p-5")}>
        <h3 className="mb-4 flex items-center gap-2 font-medium text-foreground">
          <HugeiconsIcon
            icon={Ticket01Icon}
            className="size-4 text-muted-foreground"
          />
          Ringkasan Voucher
        </h3>
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              <HugeiconsIcon icon={Clock01Icon} className="size-4 text-primary" />
              Aktif
            </span>
            <span className="font-semibold text-foreground tabular-nums">
              {stats.active}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              <HugeiconsIcon icon={Tick02Icon} className="size-4 text-primary" />
              Ditukar
            </span>
            <span className="font-semibold text-foreground tabular-nums">
              {stats.redeemed}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              <HugeiconsIcon
                icon={CancelCircleIcon}
                className="size-4 text-destructive"
              />
              Kedaluwarsa
            </span>
            <span className="font-semibold text-foreground tabular-nums">
              {stats.expired}
            </span>
          </div>
          {stats.voided ? (
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-sm text-muted-foreground">
                <HugeiconsIcon icon={Cancel01Icon} className="size-4" />
                Dibatalkan
              </span>
              <span className="font-semibold text-foreground tabular-nums">
                {stats.voided}
              </span>
            </div>
          ) : null}
        </div>
      </div>

      {showReviews ? (
        <div className={cn(ADMIN_SURFACE_CLASS, "p-5")}>
          <h3 className="mb-4 flex items-center gap-2 font-medium text-foreground">
            <HugeiconsIcon icon={StarIcon} className="size-4 text-primary" />
            Ulasan Terbaru
          </h3>
          {reviews.length > 0 ? (
            <div className="space-y-3">
              {reviews.slice(0, 3).map((review) => (
                <div
                  key={review.id}
                  className="border-l-2 border-border pl-3 text-sm"
                >
                  <div className="mb-1 flex items-center gap-1">
                    {[...Array(5)].map((_, index) => (
                      <HugeiconsIcon
                        key={index}
                        icon={StarIcon}
                        className={`size-3 ${
                          index < review.rating
                            ? "fill-warning text-warning"
                            : "text-muted-foreground"
                        }`}
                      />
                    ))}
                  </div>
                  <p className="line-clamp-1 text-muted-foreground">
                    {review.comment || "Tanpa komentar"}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {review.customerName}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Belum ada ulasan</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
