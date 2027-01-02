"use client";

import { Fragment, useState, useTransition } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Star, Send, CheckCircle, Clock } from "lucide-react";
import { useToast } from "@/context/ToastContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ANONYMOUS_REVIEWER,
  REVIEW_COMMENT_MAX_LENGTH,
  REVIEW_NAME_MAX_LENGTH,
  type ReviewEligibility,
} from "@/lib/vouchers/review";

interface ReviewPageVoucherPreview {
  service: {
    name: string;
    image: string;
  };
  eligibility?: ReviewEligibility;
}

const CLOSED_COPY: Record<Exclude<ReviewEligibility, "open">, { title: string; body: string }> = {
  not_redeemed: {
    title: "Voucher belum dipakai",
    body: "Anda bisa menulis ulasan setelah menikmati perawatan dengan voucher ini. Silakan kembali lagi nanti.",
  },
  already_reviewed: {
    title: "Ulasan sudah diterima",
    body: "Voucher ini sudah pernah diberi ulasan. Terima kasih atas masukan Anda.",
  },
};

interface ReviewPageClientProps {
  voucher: ReviewPageVoucherPreview | null;
  submitReview: (input: {
    rating: number;
    comment: string;
    customerName: string;
  }) => Promise<{ success: boolean; error?: string }>;
}

const RATING_LABELS: Record<number, string> = {
  5: "Luar biasa!",
  4: "Bagus sekali!",
  3: "Bagus",
  2: "Cukup",
  1: "Kurang",
};

export function ReviewPageClient({
  voucher,
  submitReview,
}: ReviewPageClientProps) {
  const router = useRouter();
  const { showToast } = useToast();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [isSuccess, setIsSuccess] = useState(false);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();

    if (!voucher) {
      showToast("Voucher tidak ditemukan.", "error");
      return;
    }

    if (rating === 0) {
      showToast("Silakan pilih rating terlebih dahulu.", "error");
      return;
    }

    startTransition(async () => {
      try {
        const result = await submitReview({
          rating,
          comment,
          customerName: customerName.trim() || ANONYMOUS_REVIEWER,
        });

        if (!result.success) {
          showToast(
            result.error || "Gagal mengirim review. Silakan coba lagi.",
            "error"
          );
          return;
        }

        setIsSuccess(true);
        showToast("Terima kasih atas review Anda!", "success");
      } catch (error) {
        console.error("Failed to submit review:", error);
        showToast("Gagal mengirim review. Silakan coba lagi.", "error");
      }
    });
  };

  const closed =
    voucher?.eligibility && voucher.eligibility !== "open" ? voucher.eligibility : null;

  if (isSuccess) {
    return (
      <div className="min-h-screen bg-primary flex items-center justify-center px-4">
        <div className="bg-card rounded-3xl p-8 md:p-12 max-w-lg w-full text-center shadow-2xl">
          <div className="w-20 h-20 bg-muted rounded-full flex items-center justify-center mx-auto mb-6 animate-checkmark-pop">
            <CheckCircle size={40} className="text-muted-foreground" />
          </div>
          <h1 className="font-sans font-semibold text-3xl text-foreground mb-2">
            Terima Kasih!
          </h1>
          <p className="text-muted-foreground mb-8">
            Masukan Anda membantu kami meningkatkan layanan.
          </p>
          <Button
            onClick={() => router.push("/")}
            className="w-full bg-primary hover:bg-primary/90 text-primary-foreground py-3"
          >
            Kembali ke Beranda
          </Button>
        </div>
      </div>
    );
  }

  return (
    // No dark hero here, so ask the navbar for its solid look (data-navbar-solid).
    <div data-navbar-solid className="min-h-screen bg-gradient-to-b from-muted to-background pb-12 pt-40">
      <div className="max-w-xl mx-auto px-4">
        <div className="text-center mb-8">
          <h1 className="font-sans font-semibold text-4xl text-foreground mb-2">
            Bagikan Pengalaman Anda
          </h1>
          <p className="text-muted-foreground">
            Kami ingin mendengar cerita perawatan spa Anda
          </p>
        </div>

        {voucher ? (
          <div className="bg-card p-4 rounded-xl mb-8 flex gap-4 items-center border border-border">
            <div className="relative size-16 overflow-hidden rounded-lg">
              <Image
                src={
                  voucher.service.image ||
                  "https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=200&q=80"
                }
                alt={voucher.service.name}
                fill
                sizes="64px"
                className="object-cover"
              />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Ulasan untuk</p>
              <p className="font-semibold text-foreground">
                {voucher.service.name}
              </p>
            </div>
          </div>
        ) : (
          <div className="bg-card rounded-2xl border border-border p-6 text-center text-muted-foreground">
            Voucher tidak ditemukan atau tidak dapat direview.
          </div>
        )}

        {closed ? (
          <div className="bg-card p-8 rounded-2xl shadow-spa text-center">
            {closed === "already_reviewed" ? (
              <CheckCircle size={40} className="mx-auto mb-4 text-primary" aria-hidden />
            ) : (
              <Clock size={40} className="mx-auto mb-4 text-muted-foreground" aria-hidden />
            )}
            <h2 className="font-sans font-semibold text-2xl text-foreground mb-2">
              {CLOSED_COPY[closed].title}
            </h2>
            <p className="text-muted-foreground mb-8">{CLOSED_COPY[closed].body}</p>
            <Button
              onClick={() => router.push("/")}
              className="w-full bg-primary hover:bg-primary/90 text-primary-foreground py-3"
            >
              Kembali ke Beranda
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="bg-card p-8 rounded-2xl shadow-spa">
            <fieldset className="mb-8">
              <legend className="block w-full text-foreground font-medium mb-4 text-center">
                Bagaimana pengalaman Anda?
              </legend>
              {/* Radios in reverse DOM order (5..1) laid out 1..5, so CSS sibling
                  selectors fill the hovered or checked star and every lower one. */}
              <div className="star-rating flex flex-row-reverse justify-center gap-2">
                {[5, 4, 3, 2, 1].map((star) => (
                  <Fragment key={star}>
                    <input
                      type="radio"
                      id={`rating-${star}`}
                      name="rating"
                      value={star}
                      checked={rating === star}
                      onChange={() => setRating(star)}
                      className="sr-only"
                    />
                    <label
                      htmlFor={`rating-${star}`}
                      className="star-rating-star cursor-pointer rounded-md p-1"
                    >
                      <span className="sr-only">{`Beri rating ${star} bintang`}</span>
                      <Star size={40} aria-hidden />
                    </label>
                  </Fragment>
                ))}
              </div>
              {rating > 0 ? (
                <p className="text-center text-muted-foreground mt-2 text-sm" aria-live="polite">
                  {RATING_LABELS[rating]}
                </p>
              ) : null}
            </fieldset>

            <div className="mb-6">
              <label htmlFor="review-name" className="block text-muted-foreground text-sm mb-2">
                Nama Anda (opsional)
              </label>
              <Input
                id="review-name"
                value={customerName}
                onChange={(event) => setCustomerName(event.target.value)}
                placeholder="Nama panggilan Anda"
                autoComplete="name"
                maxLength={REVIEW_NAME_MAX_LENGTH}
              />
            </div>

            <div className="mb-8">
              <label htmlFor="review-comment" className="block text-muted-foreground text-sm mb-2">
                Ceritakan lebih lanjut (opsional)
              </label>
              <textarea
                id="review-comment"
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                placeholder="Apa yang paling Anda sukai dari perawatannya?"
                rows={4}
                maxLength={REVIEW_COMMENT_MAX_LENGTH}
                className="w-full px-4 py-3 border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-ring resize-none placeholder:text-muted-foreground placeholder:transition-opacity focus:placeholder:text-transparent"
              />
            </div>

            <Button
              type="submit"
              disabled={isPending || rating === 0 || !voucher}
              className="btn-hover-lift w-full bg-primary hover:bg-primary/90 text-primary-foreground py-4 flex items-center justify-center gap-2"
            >
              {isPending ? (
                "Mengirim…"
              ) : (
                <>
                  <Send size={18} /> Kirim Ulasan
                </>
              )}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
