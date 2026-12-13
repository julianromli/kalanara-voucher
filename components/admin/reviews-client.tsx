"use client";

import { useOptimistic, useTransition } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { StarIcon } from "@hugeicons/core-free-icons";
import { AdminListPagination } from "@/components/admin/admin-list-pagination";
import { DashboardHeader } from "@/components/admin/dashboard-header";
import {
  AdminEmptyState,
  AdminFilterBar,
  AdminPageBody,
  AdminPageIntro,
  AdminSurface,
} from "@/components/admin/admin-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/context/ToastContext";
import { useAdminListUrl } from "@/hooks/use-admin-list-url";
import type { AdminPage } from "@/lib/actions/admin-pagination";
import {
  deleteReview,
  type ReviewAdminListRow,
} from "@/lib/actions/reviews";
import { cn } from "@/lib/utils";

interface ReviewsClientProps {
  initialPage: AdminPage<ReviewAdminListRow>;
}

export function ReviewsClient({
  initialPage,
}: ReviewsClientProps) {
  const { showToast } = useToast();
  const [, startDeleteTransition] = useTransition();
  const [reviews, removeReviewOptimistically] = useOptimistic(
    initialPage.rows,
    (rows, removedId: string) => rows.filter((review) => review.id !== removedId),
  );
  const {
    query: searchQuery,
    setQuery: setSearchQuery,
    filter: ratingFilter,
    setFilter: setRatingFilter,
    setPage,
    isPending: isListPending,
  } = useAdminListUrl({
    filterParam: "rating",
  });

  // The row disappears immediately; deleteReview revalidates /admin/reviews,
  // so the new page (clamped server-side if it emptied) replaces it in the same
  // transition. A failure ends the transition and the row comes back.
  const handleDeleteReview = (reviewId: string) => {
    startDeleteTransition(async () => {
      removeReviewOptimistically(reviewId);
      try {
        const success = await deleteReview(reviewId);
        if (!success) {
          throw new Error("Failed to delete review");
        }
        showToast("Ulasan berhasil dihapus.", "success");
      } catch {
        showToast("Gagal menghapus ulasan.", "error");
      }
    });
  };

  return (
    <>
      <DashboardHeader title="Ulasan" showActions={false} />
      <AdminPageBody>
        <AdminPageIntro description="Moderasi ulasan dan masukan pelanggan." />

        <AdminSurface busy={isListPending}>
          <AdminFilterBar className="mb-6">
            <Input
              placeholder="Cari ulasan..."
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              className="flex-1"
            />
            <Select value={ratingFilter} onValueChange={setRatingFilter}>
              <SelectTrigger className="w-full md:w-40">
                <SelectValue placeholder="Semua rating" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Semua rating</SelectItem>
                <SelectItem value="5">5 bintang</SelectItem>
                <SelectItem value="4">4 bintang</SelectItem>
                <SelectItem value="3">3 bintang</SelectItem>
                <SelectItem value="2">2 bintang</SelectItem>
                <SelectItem value="1">1 bintang</SelectItem>
              </SelectContent>
            </Select>
          </AdminFilterBar>

          {reviews.length === 0 ? (
            <AdminEmptyState
              title="Belum ada ulasan"
              description="Ulasan pelanggan akan muncul di sini setelah tamu mengirim umpan balik."
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {reviews.map((review) => (
                <div
                  key={review.id}
                  className="rounded-xl border border-border bg-background/60 p-5"
                >
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h3 className="truncate font-semibold">{review.customer_name}</h3>
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((ratingValue) => (
                        <HugeiconsIcon
                          key={`${review.id}-${ratingValue}`}
                          icon={StarIcon}
                          className={cn(
                            "size-4",
                            ratingValue <= review.rating
                              ? "fill-warning text-warning"
                              : "text-muted-foreground/40",
                          )}
                        />
                      ))}
                    </div>
                  </div>

                  {review.comment ? (
                    <p className="mb-4 line-clamp-3 text-sm text-pretty text-muted-foreground">
                      &ldquo;{review.comment}&rdquo;
                    </p>
                  ) : null}

                  <div className="flex items-center justify-between border-t border-border pt-3">
                    <Badge variant="outline">{review.rating}/5</Badge>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleDeleteReview(review.id)}
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                    >
                      Hapus
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <AdminListPagination
            itemLabel="ulasan"
            page={initialPage.page}
            totalCount={initialPage.totalCount}
            totalPages={initialPage.totalPages}
            onPageChange={setPage}
            disabled={isListPending}
          />
        </AdminSurface>
      </AdminPageBody>
    </>
  );
}
