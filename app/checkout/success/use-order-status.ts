"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  clearInitialStatus,
  readInitialStatus,
} from "@/lib/checkout/initial-status";
import { usesEmailDelivery, usesWhatsAppDelivery } from "@/lib/checkout/client";
import type {
  PublicOrderStatusPayload,
  PublicOrderVoucherPayload,
} from "@/lib/scalev/types";

export const INVALID_LINK_MESSAGE =
  "Link status pembayaran tidak valid atau sudah kedaluwarsa.";
const LOAD_FAILED_MESSAGE =
  "Kami belum menerima konfirmasi terbaru. Cek lagi beberapa saat lagi.";

/** Without a payment deadline, a pending order is polled this long. */
export const MAX_POLL_DURATION_MS = 30 * 60 * 1000;
/** A payment made right at the deadline can still be confirmed a bit later. */
const EXPIRY_GRACE_MS = 2 * 60 * 1000;
/** Extra polls after completion while the email or wa.me link is pending. */
const DELIVERY_EXTRA_POLLS = 4;
const DELIVERY_POLL_MS = 2500;

/** 2.5s for the first minute, 5s up to five minutes, then every 10s. */
export function pollDelay(elapsedMs: number) {
  if (elapsedMs < 60_000) return 2500;
  if (elapsedMs < 5 * 60_000) return 5000;
  return 10_000;
}

// deliverVoucher records the email result and the wa.me link a moment after
// the voucher exists, so the first "completed" poll may not have them yet.
export function whatsappLinkPending(voucher: PublicOrderVoucherPayload) {
  return usesWhatsAppDelivery(voucher.deliveryMethod) && !voucher.whatsappLink;
}

export function emailPending(voucher: PublicOrderVoucherPayload) {
  return (
    usesEmailDelivery(voucher.deliveryMethod) &&
    voucher.emailStatus !== "SENT" &&
    voucher.emailStatus !== "FAILED"
  );
}

function waitingForDelivery(payload: PublicOrderStatusPayload) {
  return (
    payload.status === "completed" &&
    (payload.vouchers ?? []).some(
      (voucher) => whatsappLinkPending(voucher) || emailPending(voucher)
    )
  );
}

function isTerminal(payload: PublicOrderStatusPayload) {
  return payload.status === "completed" || payload.status === "failed";
}

function pollDeadline(startedAt: number, expiresAt?: string | null) {
  const cap = startedAt + MAX_POLL_DURATION_MS;
  const expiresMs = expiresAt ? Date.parse(expiresAt) : Number.NaN;
  return Number.isFinite(expiresMs)
    ? Math.min(cap, expiresMs + EXPIRY_GRACE_MS)
    : cap;
}

/**
 * Loads and polls the public order status.
 *
 * A pending order is polled with backoff until its payment deadline (or
 * MAX_POLL_DURATION_MS), paused while the tab is hidden and checked at once
 * when the buyer comes back to it, e.g. from their banking app. When polling
 * gives up, `pollStopped` is true and `refresh()` starts it again.
 */
export function useOrderStatus(
  orderId: string | null,
  statusSessionId: string | null
) {
  const hasValidAccessLink = Boolean(orderId && statusSessionId);
  // create-payment hands over a first payload (QR included) so the buyer sees
  // the payment screen at once; the first poll below then confirms it.
  const [initialPayload] = useState(() =>
    hasValidAccessLink ? readInitialStatus(statusSessionId, orderId) : null
  );
  const [payload, setPayload] = useState<PublicOrderStatusPayload | null>(
    initialPayload
  );
  const [error, setError] = useState<string | null>(
    hasValidAccessLink ? null : INVALID_LINK_MESSAGE
  );
  const [pollStopped, setPollStopped] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  // Bumped by refresh() to restart the polling loop from the beginning.
  const [pollGeneration, setPollGeneration] = useState(0);
  const latestPayloadRef = useRef(initialPayload);

  const fetchStatus = useCallback(
    async (signal: AbortSignal) => {
      const response = await fetch("/api/orders/public-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ orderId, statusSessionId }),
        signal,
      });

      if (!response.ok) {
        throw new Error("Gagal memuat status pesanan.");
      }

      return (await response.json()) as PublicOrderStatusPayload;
    },
    [orderId, statusSessionId]
  );

  useEffect(() => {
    if (!hasValidAccessLink) {
      return;
    }

    const controller = new AbortController();
    const startedAt = Date.now();
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let inFlight = false;
    let isFirstPoll = true;
    let finished = false;
    let deliveryPolls = 0;

    const schedule = (delayMs: number) => {
      if (timeoutId) clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        timeoutId = null;
        // Hidden tabs wait; coming back runs the poll (see onVisible).
        if (document.visibilityState !== "hidden") void poll();
      }, delayMs);
    };

    const scheduleNextPendingPoll = () => {
      const now = Date.now();
      const deadline = pollDeadline(
        startedAt,
        latestPayloadRef.current?.paymentInstructions?.expiresAt
      );
      if (now >= deadline) {
        setPollStopped(true);
        return;
      }
      schedule(Math.min(pollDelay(now - startedAt), deadline - now));
    };

    const poll = async () => {
      if (inFlight || finished) return;
      inFlight = true;
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }

      try {
        const result = await fetchStatus(controller.signal);
        if (controller.signal.aborted) return;

        latestPayloadRef.current = result;
        setPayload(result);
        setError(null);
        clearInitialStatus(statusSessionId);

        if (isTerminal(result)) {
          setPollStopped(false);
          if (waitingForDelivery(result) && deliveryPolls < DELIVERY_EXTRA_POLLS) {
            deliveryPolls += 1;
            schedule(DELIVERY_POLL_MS);
          } else {
            finished = true;
          }
          return;
        }

        scheduleNextPendingPoll();
      } catch (pollError) {
        if (controller.signal.aborted) return;
        console.error("Public status polling failed:", pollError);
        if (!latestPayloadRef.current) {
          // Nothing to show yet: the error screen offers "Cek Lagi".
          finished = true;
          setError(LOAD_FAILED_MESSAGE);
          return;
        }
        scheduleNextPendingPoll();
      } finally {
        inFlight = false;
        if (isFirstPoll) {
          isFirstPoll = false;
          if (!controller.signal.aborted) setIsRefreshing(false);
        }
      }
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") void poll();
    };

    void poll();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);

    return () => {
      controller.abort();
      if (timeoutId) clearTimeout(timeoutId);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [fetchStatus, hasValidAccessLink, pollGeneration, statusSessionId]);

  /** Checks again now without hiding what is on screen. */
  const refresh = useCallback(() => {
    if (!hasValidAccessLink) return;
    if (latestPayloadRef.current) {
      setIsRefreshing(true);
    } else {
      setError(null);
    }
    setPollStopped(false);
    setPollGeneration((value) => value + 1);
  }, [hasValidAccessLink]);

  return {
    payload,
    error,
    isLoading: !payload && !error,
    isRefreshing,
    pollStopped,
    refresh,
  };
}
