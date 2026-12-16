"use client";

import type { FormEventHandler, ReactNode, Ref } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { CheckoutTurnstile } from "@/components/checkout/checkout-turnstile";
import { PaymentSelector } from "@/components/checkout/payment-selector";
import {
  MobileCheckoutCta,
  PricingSummary,
} from "@/components/checkout/pricing-summary";
import type { useCheckoutSubmit } from "@/hooks/use-checkout-submit";

type CheckoutState = ReturnType<typeof useCheckoutSubmit>;

interface CheckoutShellProps {
  title: string;
  description: string;
  /** Polite live region for screen reader announcements. */
  announcementRef: Ref<HTMLDivElement>;
  /** Optional notice under the heading, such as the promo countdown. */
  notice?: ReactNode;
  children: ReactNode;
}

/** Page frame shared by the checkout pages: announcer, back link, heading. */
export function CheckoutShell({
  title,
  description,
  announcementRef,
  notice,
  children,
}: CheckoutShellProps) {
  const router = useRouter();

  return (
    <div className="min-h-screen bg-background pb-28 pt-8 md:pb-8">
      <div
        ref={announcementRef}
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      />
      <div className="mx-auto mb-6 max-w-6xl px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => router.back()}
          className="group flex items-center gap-2 text-muted-foreground transition-colors hover:text-foreground"
          aria-label="Kembali ke halaman sebelumnya"
        >
          <ChevronLeft
            size={20}
            className="transition-transform group-hover:-translate-x-1"
          />
          <span>Kembali</span>
        </button>
      </div>
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <h1 className="font-sans text-2xl font-semibold text-foreground sm:text-3xl">
            {title}
          </h1>
          <p className="mt-3 text-sm text-muted-foreground sm:text-base">
            {description}
          </p>
          {notice}
        </div>
        {children}
      </div>
    </div>
  );
}

interface CheckoutFormLayoutProps {
  checkout: CheckoutState;
  idPrefix: string;
  ariaLabel: string;
  onSubmit: FormEventHandler<HTMLFormElement>;
  discountHint: string;
  /** Order lines shown above the discount and totals. */
  summary: ReactNode;
  /** Form sections; the payment method section follows them. */
  children: ReactNode;
}

/**
 * The checkout form: sections, payment methods (hidden for a free order),
 * the pricing summary with its submit button, and the mobile submit bar.
 */
export function CheckoutFormLayout({
  checkout,
  idPrefix,
  ariaLabel,
  onSubmit,
  discountHint,
  summary,
  children,
}: CheckoutFormLayoutProps) {
  const { payment } = checkout;

  return (
    <form onSubmit={onSubmit} className="mt-8 space-y-8" aria-label={ariaLabel}>
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="space-y-6">
          {children}
          {checkout.isComplimentary ? null : (
            <PaymentSelector
              idPrefix={idPrefix}
              paymentConfig={payment.paymentConfig}
              paymentError={payment.paymentError}
              paymentMethod={payment.paymentMethod}
              subPaymentMethod={payment.subPaymentMethod}
              paymentOptions={payment.paymentOptions}
              selectedPaymentOption={payment.selectedPaymentOption}
              isLoading={payment.isPaymentConfigLoading}
              onPaymentMethodChange={payment.setPaymentMethod}
              onSubPaymentMethodChange={payment.setSubPaymentMethod}
              onRetry={payment.retryPaymentOptions}
            />
          )}
          <CheckoutTurnstile
            turnstileRef={checkout.turnstileRef}
            onToken={checkout.setTurnstileToken}
          />
        </div>
        <PricingSummary
          subtotal={checkout.summarySubtotal}
          total={checkout.summaryTotal}
          discount={checkout.discount}
          discountHint={discountHint}
          isProcessing={checkout.isProcessing}
          isSubmitDisabled={checkout.submitDisabled}
        >
          {summary}
        </PricingSummary>
      </div>
      <MobileCheckoutCta
        total={checkout.summaryTotal}
        isProcessing={checkout.isProcessing}
        disabled={checkout.submitDisabled}
      />
    </form>
  );
}
