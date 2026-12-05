import { useSyncExternalStore } from "react";

// setTimeout delays above this overflow a 32-bit signed int and get clamped to 1ms.
const MAX_TIMEOUT_MS = 2_147_483_647;

function getServerSnapshot() {
  return false;
}

export function useHasReached(isoDate?: string | null): boolean {
  const expiryMs = isoDate ? new Date(isoDate).getTime() : Number.NaN;

  return useSyncExternalStore(
    (onStoreChange) => {
      if (!Number.isFinite(expiryMs) || Date.now() >= expiryMs) {
        return () => {};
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
    },
    () => Number.isFinite(expiryMs) && Date.now() >= expiryMs,
    getServerSnapshot
  );
}
