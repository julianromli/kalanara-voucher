import type { PublicOrderStatusPayload } from "@/lib/scalev/types";

const STORAGE_PREFIX = "kalanara:initial-status:";

function storageKey(statusSessionId: string) {
  return `${STORAGE_PREFIX}${statusSessionId}`;
}

function getStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * create-payment already knows the order, so it hands the status page a first
 * payload (QR included). The checkout page parks it here for the one
 * navigation to /checkout/success, scoped to this tab.
 */
export function saveInitialStatus(
  statusSessionId: string,
  payload: PublicOrderStatusPayload
) {
  try {
    getStorage()?.setItem(storageKey(statusSessionId), JSON.stringify(payload));
  } catch {
    // Private mode or a full quota: the status page loads it the slow way.
  }
}

export function readInitialStatus(
  statusSessionId: string | null,
  orderId: string | null
): PublicOrderStatusPayload | null {
  if (!statusSessionId || !orderId) {
    return null;
  }

  try {
    const raw = getStorage()?.getItem(storageKey(statusSessionId));
    if (!raw) {
      return null;
    }

    const payload = JSON.parse(raw) as PublicOrderStatusPayload;
    return payload && payload.orderId === orderId ? payload : null;
  } catch {
    return null;
  }
}

export function clearInitialStatus(statusSessionId: string | null) {
  if (!statusSessionId) {
    return;
  }

  try {
    getStorage()?.removeItem(storageKey(statusSessionId));
  } catch {
    // Nothing to clean up when storage is unavailable.
  }
}
