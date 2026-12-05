import "server-only";

import * as Sentry from "@sentry/nextjs";

export type PaymentAlertKind =
  | "paid_without_voucher"
  | "payment_verification_rejected"
  | "payment_verification_incomplete";

interface PaymentAlertContext {
  orderId: string;
  reason: string;
}

/**
 * Structured, PII-free alert for payment problems that need a human.
 * Only internal ids and machine-readable reasons are logged: never buyer
 * contact data, payloads, signatures, or secrets.
 */
export function reportPaymentAlert(
  kind: PaymentAlertKind,
  context: PaymentAlertContext
) {
  const level = kind === "payment_verification_incomplete" ? "warning" : "error";
  const line = `[PaymentAlert] ${kind} order=${context.orderId} reason=${context.reason}`;

  if (level === "error") {
    console.error(line);
  } else {
    console.warn(line);
  }

  try {
    Sentry.captureMessage(`payment_alert:${kind}`, {
      level,
      tags: { payment_alert: kind },
      extra: { orderId: context.orderId, reason: context.reason },
    });
  } catch {
    // Alerting must never break webhook processing.
  }
}
