import { useCallback, useSyncExternalStore } from "react";

// setTimeout delays above this overflow a 32-bit signed int and get clamped to 1ms.
const MAX_TIMEOUT_MS = 2_147_483_647;

function getServerSnapshot() {
  return false;
}

function noop() {}

/** Subscribes to the moment `expiryMs` passes (one timer, re-armed past the setTimeout cap). */
function subscribeToDeadline(expiryMs: number, onStoreChange: () => void) {
  if (!Number.isFinite(expiryMs) || Date.now() >= expiryMs) {
    return noop;
  }

  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  const schedule = () => {
    const remaining = expiryMs - Date.now();
    if (remaining <= 0) {
      onStoreChange();
      return;
    }

    timeoutId = setTimeout(schedule, Math.min(remaining, MAX_TIMEOUT_MS));
  };

  schedule();
  return () => {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  };
}

export function useHasReached(isoDate?: string | null): boolean {
  const expiryMs = isoDate ? new Date(isoDate).getTime() : Number.NaN;

  // Stable per deadline, so useSyncExternalStore only resubscribes when it changes.
  const subscribe = useCallback(
    (onStoreChange: () => void) => subscribeToDeadline(expiryMs, onStoreChange),
    [expiryMs]
  );
  const getSnapshot = useCallback(
    () => Number.isFinite(expiryMs) && Date.now() >= expiryMs,
    [expiryMs]
  );

  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
