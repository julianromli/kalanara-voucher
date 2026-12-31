"use client";

import { useMemo } from "react";
import { Clock } from "lucide-react";
import { useCountdown, type CountdownParts } from "@/hooks/use-countdown";
import { cn } from "@/lib/utils";

/** The "Promo berakhir" notice stays this long after the end, then hides. */
const ENDED_GRACE_MS = 24 * 60 * 60 * 1000;

export type PromoCountdownVariant = "hero" | "panel" | "card" | "notice";

interface PromoCountdownProps {
  /** ISO end time, from the announcement countdown setting. */
  endAt: string;
  variant: PromoCountdownVariant;
  className?: string;
}

const pad = (value: number) => String(value).padStart(2, "0");

const DAY_FORMAT = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const TIME_FORMAT = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** "15 Desember 2026, 23.59 WIB": the deadline in words for every variant. */
export function formatPromoDeadline(endAt: string): string {
  const date = new Date(endAt);
  const day = DAY_FORMAT.format(date);
  const time = TIME_FORMAT.format(date).replace(":", ".");
  return `${day}, ${time} WIB`;
}

/** "1 hari 04:05:06" or "04:05:06"; dashes before mount. */
export function formatClock(parts: CountdownParts | null): string {
  if (!parts) return "--:--:--";
  const clock = `${pad(parts.hours)}:${pad(parts.minutes)}:${pad(parts.seconds)}`;
  return parts.days > 0 ? `${parts.days} hari ${clock}` : clock;
}

const UNITS = [
  { key: "days", label: "Hari" },
  { key: "hours", label: "Jam" },
  { key: "minutes", label: "Menit" },
  { key: "seconds", label: "Detik" },
] as const;

/**
 * Countdown to the real promo end (the same setting as the announcement bar).
 * After the end it reads "Promo berakhir" for a day, then renders nothing.
 */
export function PromoCountdown({ endAt, variant, className }: PromoCountdownProps) {
  const { parts, ended, msSinceEnd } = useCountdown(endAt);
  const deadline = useMemo(() => formatPromoDeadline(endAt), [endAt]);

  if (ended && msSinceEnd > ENDED_GRACE_MS) return null;

  const srText = ended
    ? "Promo berakhir."
    : `Harga promo berlaku sampai ${deadline}.`;

  if (variant === "hero" || variant === "panel") {
    const isHero = variant === "hero";
    return (
      <div
        className={cn(
          "flex flex-col items-start text-primary-foreground",
          className
        )}
        data-testid={`promo-countdown-${variant}`}
      >
        <p className="sr-only">{srText}</p>
        <p
          aria-hidden="true"
          className="text-sm font-medium uppercase tracking-[0.12em] text-primary-foreground/80"
        >
          {ended ? "Promo berakhir" : "Promo berakhir dalam"}
        </p>
        {ended ? null : (
          <div aria-hidden="true" className="mt-2 flex gap-2 sm:gap-3">
            {UNITS.map(({ key, label }) => (
              <span
                key={key}
                className={cn(
                  "flex flex-col items-center rounded-lg bg-primary-foreground/12 ring-1 ring-primary-foreground/20",
                  isHero ? "min-w-16 px-3 py-2 sm:min-w-20" : "min-w-14 px-2.5 py-1.5"
                )}
              >
                <span
                  className={cn(
                    "font-semibold tabular-nums leading-none",
                    isHero ? "text-3xl sm:text-4xl" : "text-2xl"
                  )}
                >
                  {parts ? pad(parts[key]) : "--"}
                </span>
                <span className="mt-1 text-[0.6875rem] uppercase tracking-[0.08em] text-primary-foreground/75">
                  {label}
                </span>
              </span>
            ))}
          </div>
        )}
        <p aria-hidden="true" className="mt-2 text-xs text-primary-foreground/70">
          {ended ? "Harga kembali normal." : `Sampai ${deadline}`}
        </p>
      </div>
    );
  }

  if (variant === "card") {
    return (
      <p
        className={cn(
          "flex items-center gap-1.5 text-sm font-medium text-primary",
          ended && "text-foreground/60",
          className
        )}
        data-testid="promo-countdown-card"
      >
        <Clock size={15} aria-hidden="true" className="shrink-0" />
        <span className="sr-only">{srText}</span>
        <span aria-hidden="true">
          {ended ? (
            "Promo berakhir"
          ) : (
            <>
              Berakhir dalam{" "}
              <span className="whitespace-nowrap font-semibold tabular-nums">
                {formatClock(parts)}
              </span>
            </>
          )}
        </span>
      </p>
    );
  }

  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-sm text-foreground",
        className
      )}
      data-testid="promo-countdown-notice"
    >
      <Clock size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" />
      <p className="text-left">
        <span className="sr-only">{srText}</span>
        <span aria-hidden="true">
          {ended ? (
            <span className="font-semibold">Promo berakhir.</span>
          ) : (
            <>
              <span className="font-semibold">
                Promo berakhir dalam{" "}
                <span className="tabular-nums text-primary">{formatClock(parts)}</span>
              </span>
              <span className="block text-foreground/65">
                Harga promo berlaku sampai {deadline}.
              </span>
            </>
          )}
        </span>
      </p>
    </div>
  );
}
