"use client";

import { useState, useTransition } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Star, Send, CheckCircle } from "lucide-react";
import { useToast } from "@/context/ToastContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface ReviewPageVoucherPreview {
  service: {
    name: string;
    image: string;
  };
}

interface ReviewPageClientProps {
  voucher: ReviewPageVoucherPreview | null;
  submitReview: (input: {
    rating: number;
    comment: string;
    customerName: string;
  }) => Promise<{ success: boolean; error?: string }>;
}

export function ReviewPageClient({
  voucher,
  submitReview,
}: ReviewPageClientProps) {
  const router = useRouter();
  const { showToast } = useToast();
  const [rating, setRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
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
          customerName: customerName || "Anonymous Guest",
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

  if (isSuccess) {
    return (
      <div className="min-h-screen bg-primary flex items-center justify-center px-4">
        <div className="animate-scale-in bg-card rounded-3xl p-8 md:p-12 max-w-lg w-full text-center shadow-2xl">
          <div className="w-20 h-20 bg-muted rounded-full flex items-center justify-center mx-auto mb-6 animate-checkmark-pop">
            <CheckCircle size={40} className="text-muted-foreground" />
          </div>
          <h1 className="font-sans font-semibold text-3xl text-foreground mb-2">
            Thank You!
          </h1>
          <p className="text-muted-foreground mb-8">
            Your feedback helps us improve our services.
          </p>
          <Button
            onClick={() => router.push("/")}
            className="w-full bg-primary hover:bg-primary/90 text-primary-foreground py-3"
          >
            Back to Home
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-muted to-background pb-12 pt-40">
      <div className="max-w-xl mx-auto px-4">
        <div className="animate-fade-slide-up text-center mb-8">
          <h1 className="font-sans font-semibold text-4xl text-foreground mb-2">
            Share Your Experience
          </h1>
          <p className="text-muted-foreground">
            We&apos;d love to hear about your spa journey
          </p>
        </div>

        {voucher ? (
          <div className="animate-scale-in animate-stagger-1 bg-card p-4 rounded-xl mb-8 flex gap-4 items-center border border-border">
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
              <p className="text-sm text-muted-foreground">Reviewing</p>
              <p className="font-semibold text-foreground">
                {voucher.service.name}
              </p>
            </div>
          </div>
        ) : (
          <div className="animate-scale-in bg-card rounded-2xl border border-border p-6 text-center text-muted-foreground">
            Voucher tidak ditemukan atau tidak dapat direview.
          </div>
        )}

        <form onSubmit={handleSubmit} className="animate-fade-slide-up animate-stagger-2 bg-card p-8 rounded-2xl shadow-spa">
          <div className="mb-8">
            <label className="block text-foreground font-medium mb-4 text-center">
              How was your experience?
            </label>
            <div className="flex justify-center gap-2">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  aria-label={`Beri rating ${star} bintang`}
                  aria-pressed={rating === star}
                  onClick={() => setRating(star)}
                  onMouseEnter={() => setHoverRating(star)}
                  onMouseLeave={() => setHoverRating(0)}
                  className="p-1 transition-transform duration-150 ease-out hover:scale-110 motion-reduce:transition-none motion-reduce:hover:scale-100"
                >
                  <Star
                    size={40}
                    className={`transition-colors ${
                      star <= (hoverRating || rating)
                        ? "text-primary fill-primary"
                        : "text-muted-foreground/30"
                    }`}
                  />
                </button>
              ))}
            </div>
            {rating > 0 ? (
              <p className="text-center text-muted-foreground mt-2 text-sm">
                {rating === 5 && "Excellent!"}
                {rating === 4 && "Great!"}
                {rating === 3 && "Good"}
                {rating === 2 && "Fair"}
                {rating === 1 && "Poor"}
              </p>
            ) : null}
          </div>

          <div className="mb-6">
            <label className="block text-muted-foreground text-sm mb-2">
              Your Name (Optional)
            </label>
            <Input
              value={customerName}
              onChange={(event) => setCustomerName(event.target.value)}
              placeholder="How should we call you?"
            />
          </div>

          <div className="mb-8">
            <label className="block text-muted-foreground text-sm mb-2">
              Tell us more (Optional)
            </label>
            <textarea
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              placeholder="What did you enjoy most about your experience?"
              rows={4}
              className="w-full px-4 py-3 border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-ring resize-none placeholder:text-muted-foreground placeholder:transition-opacity focus:placeholder:text-transparent"
            />
          </div>

          <Button
            type="submit"
            disabled={isPending || rating === 0 || !voucher}
            className="btn-hover-lift w-full bg-primary hover:bg-primary/90 text-primary-foreground py-4 flex items-center justify-center gap-2"
          >
            {isPending ? (
              "Submitting..."
            ) : (
              <>
                <Send size={18} /> Submit Review
              </>
            )}
          </Button>
        </form>
      </div>
    </div>
  );
}
