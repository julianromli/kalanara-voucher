import type {
  ScalevCheckoutRequest,
  ScalevCreatePaymentErrorCode,
  ScalevCreatePaymentResponse,
} from "@/lib/scalev/types";
import { saveInitialStatus } from "@/lib/checkout/initial-status";
import { isScalevHostedPublicOrderUrl } from "@/lib/scalev/urls";

export const POPUP_BLOCKED_MESSAGE =
  "Popup pembayaran diblokir browser. Buka halaman pembayaran dari halaman status pembayaran.";

export const PAYMENT_REDIRECTING_PATH = "/checkout/redirecting";

/** A refused create-payment call, with the server's code for the form. */
export class CheckoutRequestError extends Error {
  readonly errorCode?: ScalevCreatePaymentErrorCode;
  readonly rejectedEmail?: string;

  constructor(result: ScalevCreatePaymentResponse) {
    super(result.error || "Gagal membuat pembayaran.");
    this.name = "CheckoutRequestError";
    this.errorCode = result.errorCode;
    this.rejectedEmail = result.rejectedEmail;
  }
}

export interface CompletedPayment {
  paymentOrderId: string;
  statusSessionId: string;
}

interface SubmitCheckoutPaymentOptions {
  request: ScalevCheckoutRequest;
  onPopupBlocked: () => void;
}

export async function submitCheckoutPayment({
  request,
  onPopupBlocked,
}: SubmitCheckoutPaymentOptions): Promise<CompletedPayment> {
  // QRIS shows its QR on our own status page, so there is no payment page to
  // open: no popup, no iOS popup-blocking risk, and one navigation in total.
  // Other methods keep the popup, which has to open inside the click handler.
  const needsPaymentWindow = request.paymentMethod !== "qris";
  const paymentWindow = needsPaymentWindow
    ? window.open(PAYMENT_REDIRECTING_PATH, "_blank")
    : null;

  try {
    const response = await fetch("/api/scalev/create-payment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
    const result = (await response.json()) as ScalevCreatePaymentResponse;
    if (
      !response.ok ||
      !result.success ||
      !result.paymentOrderId ||
      !result.statusSessionId ||
      (!result.complimentary && !result.paymentLink)
    ) {
      throw new CheckoutRequestError(result);
    }

    if (result.initialStatus) {
      saveInitialStatus(result.statusSessionId, result.initialStatus);
    }

    if (result.complimentary) {
      paymentWindow?.close();
      return {
        paymentOrderId: result.paymentOrderId,
        statusSessionId: result.statusSessionId,
      };
    }

    const paymentLink = result.paymentLink;
    if (!paymentLink) {
      throw new Error(result.error || "Gagal membuat pembayaran.");
    }

    const shouldOpenPaymentWindow =
      needsPaymentWindow && !isScalevHostedPublicOrderUrl(paymentLink);
    if (paymentWindow && shouldOpenPaymentWindow) {
      paymentWindow.location.href = paymentLink;
    } else if (paymentWindow) {
      paymentWindow.close();
    } else if (shouldOpenPaymentWindow) {
      onPopupBlocked();
    }

    return {
      paymentOrderId: result.paymentOrderId,
      statusSessionId: result.statusSessionId,
    };
  } catch (error) {
    paymentWindow?.close();
    throw error;
  }
}

export function getPaymentStatusPath(payment: CompletedPayment) {
  return `/checkout/success?order_id=${encodeURIComponent(payment.paymentOrderId)}&status_session_id=${encodeURIComponent(payment.statusSessionId)}`;
}
