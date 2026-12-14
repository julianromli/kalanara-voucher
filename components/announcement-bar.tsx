"use client";

import { useState, useEffect } from "react";
import { X } from "lucide-react";

interface AnnouncementBarProps {
  text?: string;
  countdownEndAt?: string;
  countdownEnabled?: boolean;
}

function getCountdownTarget(countdownEndAt?: string): Date | null {
  if (!countdownEndAt) {
    return null;
  }

  const target = new Date(countdownEndAt);
  return Number.isNaN(target.getTime()) ? null : target;
}

function padCountdownPart(value: number): string {
  return String(value).padStart(2, "0");
}

function formatCountdown(msLeft: number): string {
  const days = Math.floor(msLeft / (1000 * 60 * 60 * 24));
  const hours = Math.floor((msLeft / (1000 * 60 * 60)) % 24);
  const minutes = Math.floor((msLeft / 1000 / 60) % 60);
  const seconds = Math.floor((msLeft / 1000) % 60);
  const clock = `${padCountdownPart(hours)}:${padCountdownPart(minutes)}:${padCountdownPart(seconds)}`;
  return days > 0 ? `${padCountdownPart(days)}:${clock}` : clock;
}

export function AnnouncementBar({
  text,
  countdownEndAt,
  countdownEnabled = true,
}: AnnouncementBarProps) {
  const [isVisible, setIsVisible] = useState(true);
  // null until the first tick after mount: the server cannot know the clock.
  const [countdown, setCountdown] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);

  const target = countdownEnabled ? getCountdownTarget(countdownEndAt) : null;
  const targetTime = target?.getTime() ?? null;

  useEffect(() => {
    if (targetTime === null) return;

    let interval: ReturnType<typeof setInterval> | undefined;
    const tick = () => {
      const msLeft = Math.max(targetTime - Date.now(), 0);
      setCountdown(formatCountdown(msLeft));
      setEnded(msLeft === 0);
      if (msLeft === 0 && interval !== undefined) clearInterval(interval);
      return msLeft;
    };

    if (tick() > 0) interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [targetTime]);

  if (!isVisible) return null;

  return (
    <div className="relative w-full bg-foreground text-background text-xs sm:text-sm py-2 px-12 text-center font-medium tracking-wide">
      {targetTime !== null && ended ? (
        "PROMO BERAKHIR"
      ) : (
        <>
          {text}
          {targetTime !== null ? (
            <>
              {" "}
              <span className="font-bold tabular-nums">
                {countdown ?? <span aria-hidden="true">--:--:--</span>}
              </span>
            </>
          ) : null}
        </>
      )}
      <button
        type="button"
        onClick={() => setIsVisible(false)}
        className="absolute right-0 top-1/2 inline-flex size-11 -translate-y-1/2 touch-manipulation items-center justify-center text-background/80 transition-colors duration-150 hover:text-background"
        aria-label="Tutup pengumuman"
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
