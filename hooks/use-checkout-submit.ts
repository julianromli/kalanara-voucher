"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { TurnstileInstance } from "@marsidev/react-turnstile";
import { TURNSTILE_SITE_KEY } from "@/components/checkout/checkout-turnstile";
import { useToast } from "@/context/ToastContext";
import { useCheckoutDiscount } from "@/hooks/use-checkout-discount";
import { usePaymentOptions } from "@/hooks/usePaymentOptions";
import { usePrefetchPaymentStatus } from "@/hooks/use-prefetch-payment-status";
import {
  CheckoutRequestError,
  type CompletedPayment,
  getPaymentStatusPath,
  POPUP_BLOCKED_MESSAGE,
  submitCheckoutPayment,
} from "@/lib/checkout/payment-client";
import type {
  ScalevCartCheckoutRequest,
  ScalevCheckoutConfig,
  ScalevLegacyCheckoutRequest,
} from "@/lib/scalev/types";

type PaymentFields = "expectedSubtotal" | "discountCode" | "paymentMethod" | "subPaymentMethod";

/** A checkout request without the discount and payment fields this hook adds. */
export type CheckoutRequestBody =
  | Omit<ScalevLegacyCheckoutRequest, PaymentFields>
  | Omit<ScalevCartCheckoutRequest, PaymentFields>;

interface UseCheckoutSubmitOptions {
  initialPaymentConfig: ScalevCheckoutConfig;
  /** Total before any discount. */
  baseTotal: number;
  customerEmail: string;
  customerPhone: string;
  serviceIds: string[];
  /** Prefix for the console error when create-payment fails. */
  errorLabel: string;
  /**
   * The server refused an address (a disposable inbox, or a domain that
   * cannot receive mail). The page puts the
   * message on the field that holds it; the toast still shows.
   */
  onRejectedEmail?: (email: string, message: string) => void;
}

/**
 * Payment options, discount, totals and submission shared by the
 * single-voucher and cart checkout pages.
 */
export function useCheckoutSubmit({
  initialPaymentConfig,
  baseTotal,
  customerEmail,
  customerPhone,
  serviceIds,
  errorLabel,
  onRejectedEmail,
}: UseCheckoutSubmitOptions) {
  const router = useRouter();
  usePrefetchPaymentStatus();
  const { showToast } = useToast();
  const payment = usePaymentOptions(initialPaymentConfig);
  const discount = useCheckoutDiscount({
    customerEmail,
    customerPhone,
    serviceIds,
    showToast,
  });
  const [isProcessing, setIsProcessing] = useState(false);
  // Turnstile token for the next submit; null while the check is running,
  // after it expired, and after a submit used it (tokens pass only once).
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const turnstileRef = useRef<TurnstileInstance | undefined>(undefined);
  const waitingForBotCheck = Boolean(TURNSTILE_SITE_KEY) && !turnstileToken;
  // State updates land after the click; the ref stops a second submit
  // (double click, Enter) that arrives before the button re-renders disabled.
  const inFlightRef = useRef(false);

  const summarySubtotal = discount.appliedDiscount?.subtotalAmount ?? baseTotal;
  const summaryTotal = discount.appliedDiscount?.totalAmount ?? baseTotal;
  const isComplimentary = summaryTotal === 0;
  // Disabled submit buttons also block Enter-key (implicit) submission, so
  // onSubmit never runs without a usable payment method.
  const submitDisabled =
    isProcessing ||
    waitingForBotCheck ||
    (!isComplimentary &&
      (!payment.paymentMethod ||
        (payment.paymentMethod === "va" && !payment.subPaymentMethod) ||
        payment.isPaymentConfigLoading ||
        Boolean(payment.paymentError)));

  const submitCheckout = async (
    body: CheckoutRequestBody,
    onCreated?: (result: CompletedPayment) => void
  ) => {
    if (inFlightRef.current || submitDisabled) return;
    inFlightRef.current = true;
    setIsProcessing(true);

    const paymentFields = {
      discountCode: discount.appliedDiscount?.code,
      expectedSubtotal: summarySubtotal,
      paymentMethod: isComplimentary
        ? undefined
        : (payment.paymentMethod ?? undefined),
      subPaymentMethod:
        !isComplimentary && payment.paymentMethod === "va"
          ? payment.subPaymentMethod || undefined
          : undefined,
    };

    const botCheckFields = turnstileToken ? { turnstileToken } : {};

    try {
      const result = await submitCheckoutPayment({
        request: { ...body, ...paymentFields, ...botCheckFields },
        onPopupBlocked: () => showToast(POPUP_BLOCKED_MESSAGE, "info"),
      });
      onCreated?.(result);
      // Stay "processing" while the status page loads: re-enabling the button
      // here would let a second tap create a second order mid-navigation.
      router.push(getPaymentStatusPath(result));
    } catch (error) {
      console.error(`${errorLabel}:`, error);
      if (error instanceof CheckoutRequestError && error.rejectedEmail) {
        onRejectedEmail?.(error.rejectedEmail, error.message);
      }
      if (error instanceof CheckoutRequestError && error.errorCode === "PRICE_CHANGED") {
        // Reload current prices; a discount quote for the old price is stale.
        discount.removeDiscount();
        router.refresh();
      }
      showToast(
        error instanceof Error
          ? error.message
          : "Gagal memproses pembayaran. Silakan coba lagi.",
        "error"
      );
      // The server spent the token: fetch a fresh one for the next try.
      setTurnstileToken(null);
      turnstileRef.current?.reset();
      inFlightRef.current = false;
      setIsProcessing(false);
    }
  };

  return {
    payment,
    discount,
    isProcessing,
    summarySubtotal,
    summaryTotal,
    isComplimentary,
    submitDisabled,
    submitCheckout,
    turnstileRef,
    setTurnstileToken,
  };
}
