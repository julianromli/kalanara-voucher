import "server-only";

import { randomBytes } from "node:crypto";
import {
  transitionOrderPaymentState,
  type GatewayPaymentUpdate,
} from "@/lib/payment/payment-state";
import { getAdminClient } from "@/lib/supabase/admin";
import type { ScalevPaymentMethod, ScalevVABankCode } from "@/lib/scalev/types";
import type { DeliveryMethod, SendTo } from "@/lib/types";
import { rpcResult } from "@/lib/vouchers/status";

export interface CheckoutOrderInput {
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  payment_method?: ScalevPaymentMethod;
  sub_payment_method?: ScalevVABankCode;
  store_id?: string | null;
  discount_code_id?: string | null;
  subtotal_amount: number;
  discount_amount?: number;
}

export interface CheckoutOrderItemInput {
  service_id: string;
  recipient_name: string;
  recipient_email?: string | null;
  recipient_phone?: string | null;
  sender_message?: string | null;
  delivery_method: DeliveryMethod;
  send_to: SendTo;
}

export type CreateCheckoutOrderResult =
  | { status: "ok"; order: { id: string; payment_order_id: string } }
  | { status: "price_changed" }
  | { status: "service_unavailable" }
  | { status: "discount_rejected"; reason: string; message: string }
  | { status: "invalid" }
  | { status: "error" };

export type { GatewayPaymentUpdate } from "@/lib/payment/payment-state";

function generatePublicAccessToken(): string {
  return randomBytes(24).toString("base64url");
}

/**
 * Creates the order, its items and its discount reservation in one
 * transaction. The database prices every item and refuses the order when
 * its subtotal differs from the one the caller computed.
 */
export async function createCheckoutOrder(
  data: CheckoutOrderInput,
  items: readonly CheckoutOrderItemInput[]
): Promise<CreateCheckoutOrderResult> {
  const { data: result, error } = await getAdminClient().rpc(
    "create_checkout_order",
    {
      p_order: {
        customer_name: data.customer_name,
        customer_email: data.customer_email,
        customer_phone: data.customer_phone,
        public_access_token: generatePublicAccessToken(),
        payment_method: data.payment_method || null,
        sub_payment_method: data.sub_payment_method || null,
        store_id: data.store_id || null,
        discount_code_id: data.discount_code_id ?? null,
        subtotal_amount: data.subtotal_amount,
        discount_amount: data.discount_amount ?? 0,
      },
      p_items: items.map((item) => ({
        service_id: item.service_id,
        recipient_name: item.recipient_name,
        recipient_email: item.recipient_email || null,
        recipient_phone: item.recipient_phone || null,
        sender_message: item.sender_message || null,
        delivery_method: item.delivery_method,
        send_to: item.send_to,
      })),
    }
  );

  if (error) {
    console.error("Error creating checkout order:", {
      code: error.code,
      message: error.message,
    });
    return { status: "error" };
  }

  const body = rpcResult(result);
  switch (body.status) {
    case "ok":
      if (
        typeof body.order_id === "string" &&
        body.order_id &&
        typeof body.payment_order_id === "string" &&
        body.payment_order_id
      ) {
        return {
          status: "ok",
          order: { id: body.order_id, payment_order_id: body.payment_order_id },
        };
      }
      break;
    case "price_changed":
    case "service_unavailable":
      return { status: body.status };
    case "discount_rejected":
      return {
        status: "discount_rejected",
        reason: typeof body.reason === "string" ? body.reason : "INVALID",
        message:
          (typeof body.message === "string" && body.message) ||
          "Kode diskon belum bisa dipakai.",
      };
    case "invalid":
      console.error("Checkout order rejected as invalid:", body.reason);
      return { status: "invalid" };
  }

  console.error("Unexpected checkout order result:", body.status);
  return { status: "error" };
}

export async function markOrderFailedFromGateway(
  orderId: string,
  details?: Pick<
    GatewayPaymentUpdate,
    | "paymentProvider"
    | "transactionId"
    | "paymentType"
    | "transactionTime"
    | "scalevOrderPk"
    | "scalevOrderId"
    | "scalevPgReferenceId"
    | "scalevPaymentMethod"
    | "scalevSubPaymentMethod"
    | "scalevStoreUniqueId"
    | "scalevRawStatus"
    | "scalevRawPaymentStatus"
  >
): Promise<boolean> {
  const receiptTime = new Date().toISOString();
  const result = await transitionOrderPaymentState({
    orderId,
    targetStatus: "FAILED",
    provider: details?.paymentProvider || "scalev",
    providerEventAt: details?.transactionTime || receiptTime,
    providerEventAtIsFallback: !details?.transactionTime,
    gatewayUpdate: {
      ...details,
      transactionTime: details?.transactionTime || receiptTime,
      scalevLastCheckedAt: receiptTime,
    },
  });

  return result.accepted;
}
