"use client";

import { useSyncExternalStore } from "react";

/**
 * One shared one-second clock for every countdown on the page, so a grid of
 * cards does not start an interval each.
 */
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
let now = 0;

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (timer === undefined) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      listeners.forEach((notify) => notify());
    }, 1000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
      now = 0;
    }
  };
}

function getSnapshot() {
  if (now === 0) now = Date.now();
  return now;
}

/** The server cannot know the clock: render a placeholder until mount. */
function getServerSnapshot(): number | null {
  return null;
}

export interface CountdownParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

export interface CountdownState {
  /** null before mount (server render and hydration). */
  parts: CountdownParts | null;
  /** The end time has passed. */
  ended: boolean;
  /** Milliseconds since the end; 0 while running or before mount. */
  msSinceEnd: number;
}

export function splitCountdown(msLeft: number): CountdownParts {
  const totalSeconds = Math.max(Math.floor(msLeft / 1000), 0);
  return {
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
  };
}

export function useCountdown(endAt: string): CountdownState {
  const current = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const target = new Date(endAt).getTime();

  if (current === null || Number.isNaN(target)) {
    return { parts: null, ended: false, msSinceEnd: 0 };
  }
  const msLeft = target - current;
  return {
    parts: splitCountdown(msLeft),
    ended: msLeft <= 0,
    msSinceEnd: msLeft <= 0 ? -msLeft : 0,
  };
}
