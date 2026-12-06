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

function formatCountdown(timeLeft: {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}): string {
  const clock = `${padCountdownPart(timeLeft.hours)}:${padCountdownPart(timeLeft.minutes)}:${padCountdownPart(timeLeft.seconds)}`;
  return timeLeft.days > 0 ? `${padCountdownPart(timeLeft.days)}:${clock}` : clock;
}

function getCountdownPlaceholder(countdownEndAt?: string): string {
  const target = getCountdownTarget(countdownEndAt);
  if (!target) {
    return "00:00:00";
  }

  const days = Math.floor(
    Math.max(target.getTime() - Date.now(), 0) / (1000 * 60 * 60 * 24)
  );
  return days > 0 ? "00:00:00:00" : "00:00:00";
}

export function AnnouncementBar({
  text = "FLASH SALE 5.5 ...... BERAKHIR DALAM",
  countdownEndAt,
  countdownEnabled = true,
}: AnnouncementBarProps) {
  const [isVisible, setIsVisible] = useState(true);
  const [timeLeft, setTimeLeft] = useState({
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
  });
  const [isMounted, setIsMounted] = useState(false);

  const showCountdown = countdownEnabled && getCountdownTarget(countdownEndAt) !== null;

  useEffect(() => {
    if (!showCountdown) {
      return;
    }

    const target = getCountdownTarget(countdownEndAt);
    if (!target) {
      return;
    }

    const mountTimer = setTimeout(() => setIsMounted(true), 10);
    const calculateTimeLeft = () => {
      const now = new Date();
      const difference = Math.max(target.getTime() - now.getTime(), 0);
      const days = Math.floor(difference / (1000 * 60 * 60 * 24));
      const hours = Math.floor((difference / (1000 * 60 * 60)) % 24);
      const minutes = Math.floor((difference / 1000 / 60) % 60);
      const seconds = Math.floor((difference / 1000) % 60);

      setTimeLeft({ days, hours, minutes, seconds });
    };

    calculateTimeLeft();
    const timer = setInterval(calculateTimeLeft, 1000);
    return () => {
      clearInterval(timer);
      clearTimeout(mountTimer);
    };
  }, [countdownEndAt, showCountdown]);

  if (!isVisible) return null;

  return (
    <div className="relative w-full bg-foreground text-background text-xs sm:text-sm py-2 px-12 text-center font-medium tracking-wide">
      {text}
      {showCountdown ? (
        <>
          {" "}
          <span className="font-bold tabular-nums">
            {isMounted
              ? formatCountdown(timeLeft)
              : getCountdownPlaceholder(countdownEndAt)}
          </span>
        </>
      ) : null}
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
