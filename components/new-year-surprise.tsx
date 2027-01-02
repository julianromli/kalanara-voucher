"use client";

import { useState } from "react";
import Image from "next/image";
import { Sparkle, XIcon } from "lucide-react";
import { AddToCartButton } from "@/components/add-to-cart-button";
import { NewYearFireworks } from "@/components/new-year-fireworks";
import { formatClock, formatPromoDeadline } from "@/components/promo-countdown";
import type { SurpriseGift } from "@/components/services-section";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useCountdown } from "@/hooks/use-countdown";
import { formatCurrency } from "@/lib/constants";
import type { SurpriseCopy } from "@/lib/seasonalPromoCopy";
import { cn } from "@/lib/utils";
import { formatBundleLine } from "@/lib/utils/serviceDisplay";

interface NewYearSurpriseProps {
  copy: SurpriseCopy;
  gifts: SurpriseGift[];
  /** Real promo end; the whole surprise disappears after it. */
  endAt: string;
}

/** Time for the flap and letter to move before the gift is shown. */
const OPENING_MS = 750;

function shuffled<T>(items: readonly T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

function Envelope({ open = false, className }: { open?: boolean; className?: string }) {
  return (
    <span aria-hidden="true" data-open={open} className={cn("envelope", className)}>
      <span className="envelope-body" />
      <span className="envelope-letter" />
      <span className="envelope-flap" />
      <span className="envelope-seal">
        <Sparkle fill="currentColor" strokeWidth={0} />
      </span>
    </span>
  );
}

/**
 * Floating "there is a surprise for you" button and its three envelopes. Each
 * holds a bundle that is really on sale, so the copy never promises a prize.
 */
export function NewYearSurprise({ copy, gifts, endAt }: NewYearSurpriseProps) {
  const { parts, ended } = useCountdown(endAt);
  const [dismissed, setDismissed] = useState(false);
  const [open, setOpen] = useState(false);
  const [order, setOrder] = useState<SurpriseGift[]>(gifts);
  const [picked, setPicked] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);

  if (ended || gifts.length === 0) return null;

  const start = () => {
    setOrder(shuffled(gifts));
    setPicked(null);
    setRevealed(false);
    setOpen(true);
  };

  const pickEnvelope = (index: number) => {
    if (picked !== null) return;
    setPicked(index);
    window.setTimeout(() => setRevealed(true), OPENING_MS);
  };

  const gift = revealed && picked !== null ? order[picked] : undefined;
  const clock = formatClock(parts);

  return (
    <>
      {dismissed ? null : (
        <div className="fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pointer-events-none sm:justify-end sm:px-6">
          <div className="pointer-events-auto flex items-center rounded-xl border border-primary-foreground/25 bg-primary text-primary-foreground shadow-lg">
            <button
              type="button"
              onClick={start}
              className="flex min-h-14 touch-manipulation items-center gap-3 rounded-l-xl py-2.5 pl-4 pr-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
            >
              <span className="envelope-wiggle w-10 shrink-0">
                <Envelope />
              </span>
              <span className="flex flex-col">
                <span className="text-base font-semibold leading-tight">{copy.teaser}</span>
                <span className="mt-0.5 text-sm tabular-nums text-primary-foreground/80">
                  <span className="sr-only">Berlaku sampai {formatPromoDeadline(endAt)}</span>
                  <span aria-hidden="true">Hilang dalam {clock}</span>
                </span>
              </span>
            </button>
            <button
              type="button"
              aria-label="Tutup kejutan"
              onClick={() => setDismissed(true)}
              className="flex size-11 shrink-0 items-center justify-center text-primary-foreground/70 hover:text-primary-foreground"
            >
              <XIcon size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto border-primary-foreground/20 bg-primary p-0 text-primary-foreground sm:max-w-md">
          {gift ? <NewYearFireworks durationMs={2200} /> : null}
          <div className="relative px-6 pb-7 pt-8 text-center">
            <Image
              src="/logo-kalanara-light.png"
              alt=""
              width={128}
              height={33}
              className="mx-auto h-auto w-24"
            />
            {gift ? (
              <div className="gift-reveal mt-6" aria-live="polite">
                <DialogTitle className="t-title text-3xl leading-tight">
                  Kamu hemat {formatCurrency(gift.savings.amount)}
                </DialogTitle>
                <div className="mt-6 rounded-lg bg-background p-5 text-left text-foreground">
                  {gift.promotionName ? (
                    <p className="mb-2 w-fit max-w-full rounded-md border border-primary/30 px-2 py-0.5 text-xs font-semibold text-primary break-words">
                      {gift.promotionName}
                    </p>
                  ) : null}
                  <p className="text-xl font-semibold leading-snug text-balance">{gift.name}</p>
                  {gift.sessionCount ? (
                    <p className="mt-1 text-sm font-medium text-foreground/70">{gift.sessionCount} sesi</p>
                  ) : null}
                  {gift.contents?.length ? (
                    <ul aria-label="Isi paket" className="mt-3 space-y-1 text-sm">
                      {gift.contents.map((line) => (
                        <li key={`${line.name}-${line.duration}`} className="flex items-baseline justify-between gap-3">
                          <span className="min-w-0 break-words">{formatBundleLine(line)}</span>
                          {line.duration ? (
                            <span className="shrink-0 tabular-nums text-foreground/60">{line.duration} menit</span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {gift.body ? (
                    <DialogDescription className="mt-2 text-sm leading-[1.55] text-foreground/70">
                      {gift.body}
                    </DialogDescription>
                  ) : (
                    <DialogDescription className="sr-only">Paket bundle tahun baru</DialogDescription>
                  )}
                  <p className="mt-4 flex items-baseline gap-2">
                    <span className="text-3xl font-semibold tabular-nums">
                      {formatCurrency(gift.service.price)}
                    </span>
                    <s className="text-base tabular-nums text-foreground/55">
                      <span className="sr-only">Harga normal </span>
                      {formatCurrency(gift.listPrice)}
                    </s>
                  </p>
                  <div onClick={() => setOpen(false)}>
                    <AddToCartButton service={gift.service} layout="featured" className="mt-5">
                      Ambil sekarang
                    </AddToCartButton>
                  </div>
                </div>
                <p className="mt-4 text-sm tabular-nums text-primary-foreground/80">
                  Harga ini hilang dalam <span className="font-semibold">{clock}</span>
                </p>
                <button
                  type="button"
                  onClick={start}
                  className="mt-1 inline-flex min-h-11 items-center text-base font-medium underline decoration-primary-foreground/40 underline-offset-[0.2em] hover:decoration-primary-foreground"
                >
                  Buka amplop lain
                </button>
              </div>
            ) : (
              <>
                <DialogTitle className="t-title mt-6 text-3xl leading-tight">
                  {copy.title}
                </DialogTitle>
                <DialogDescription className="mt-3 text-base text-primary-foreground/80">
                  {copy.description}
                </DialogDescription>
                <div className="mb-3 mt-12 grid grid-cols-3 gap-3 sm:gap-4">
                  {order.map((item, index) => (
                    <button
                      key={item.service.id}
                      type="button"
                      aria-label={`Buka amplop ${index + 1}`}
                      disabled={picked !== null && picked !== index}
                      onClick={() => pickEnvelope(index)}
                      className="touch-manipulation rounded-md transition-opacity duration-250 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary-foreground disabled:opacity-30"
                    >
                      <Envelope open={picked === index} />
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
