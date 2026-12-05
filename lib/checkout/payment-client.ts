import type {
  ScalevCheckoutRequest,
  ScalevCreatePaymentResponse,
} from "@/lib/scalev/types";
import { isScalevHostedPublicOrderUrl } from "@/lib/scalev/urls";

export const POPUP_BLOCKED_MESSAGE =
  "Popup pembayaran diblokir browser. Buka halaman pembayaran dari halaman status pembayaran.";

export const PAYMENT_REDIRECTING_PATH = "/checkout/redirecting";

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
  const paymentWindow = window.open(PAYMENT_REDIRECTING_PATH, "_blank");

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
      throw new Error(result.error || "Gagal membuat pembayaran.");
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

    const shouldOpenPaymentWindow = !isScalevHostedPublicOrderUrl(paymentLink);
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
