import "server-only";

import { appUrl } from "@/lib/app-url";
import {
  getEmailIdempotencyKey,
  renderVoucherEmailHtml,
  sendVoucherEmailMessage,
  voucherBuyerCopySubject,
  voucherGiftSubject,
  type VoucherEmailSendResult,
} from "@/lib/email/voucher-email";
import { isValidEmailAddress, sameEmailAddress } from "@/lib/email-address";
import { getPublicOrderDetailsWithItems } from "@/lib/payment/order-capability-reads";
import { generateWhatsAppUrl } from "@/lib/utils/whatsapp";

export interface AuthorizedVoucherDelivery {
  orderId: string;
  token: string;
  voucherId: string;
  sendTo: string | null;
  voucherCode: string;
  recipientEmail: string | null;
  buyerEmail: string | null;
  recipientPhone: string | null;
  recipientName: string;
  senderName: string;
  senderMessage: string | null;
  serviceName: string;
  serviceDuration: number;
  amount: number;
  expiryDate: string;
}

type PublicOrderWithItems = NonNullable<Awaited<ReturnType<typeof getPublicOrderDetailsWithItems>>>;
type PublicOrderItem = PublicOrderWithItems["order_items"][number];
type DeliveryVoucher = NonNullable<PublicOrderItem["vouchers"]>;
type DeliveryService = NonNullable<PublicOrderItem["services"]>;

function getRecipientPhone(order: PublicOrderWithItems, item: PublicOrderItem) {
  return item.send_to === "RECIPIENT"
    ? item.recipient_phone
    : order.customer_phone;
}

function mapAuthorizedVoucherDelivery(
  order: PublicOrderWithItems,
  voucher: DeliveryVoucher,
  service: DeliveryService,
  recipientPhone: string | null,
  sendTo: string | null
): AuthorizedVoucherDelivery {
  return {
    orderId: order.payment_order_id || order.id,
    token: order.public_access_token,
    voucherId: voucher.id,
    sendTo,
    voucherCode: voucher.code,
    recipientEmail: voucher.recipient_email,
    buyerEmail: order.customer_email ?? null,
    recipientPhone,
    recipientName: voucher.recipient_name,
    senderName: voucher.sender_name,
    senderMessage: voucher.sender_message,
    serviceName: service.name,
    serviceDuration: service.duration,
    amount: voucher.amount,
    expiryDate: voucher.expiry_date,
  };
}

function toDelivery(
  order: PublicOrderWithItems,
  item: PublicOrderItem
): AuthorizedVoucherDelivery | null {
  if (!item.vouchers || !item.services) {
    return null;
  }

  return mapAuthorizedVoucherDelivery(
    order,
    item.vouchers,
    item.services,
    getRecipientPhone(order, item),
    item.send_to ?? null
  );
}

function toLegacyDelivery(
  order: PublicOrderWithItems
): AuthorizedVoucherDelivery | null {
  const voucher = order.vouchers;
  const service = voucher?.services ?? order.services;
  if (!voucher || !service) {
    return null;
  }

  return mapAuthorizedVoucherDelivery(
    order,
    voucher,
    service,
    order.send_to === "RECIPIENT"
      ? order.recipient_phone
      : order.customer_phone,
    order.send_to ?? null
  );
}

export async function getAuthorizedVoucherDelivery(
  orderId: string,
  token: string,
  orderItemId?: string
): Promise<AuthorizedVoucherDelivery | null> {
  const order = await getPublicOrderDetailsWithItems(orderId, token);
  if (!order || order.payment_status !== "COMPLETED") {
    return null;
  }

  if (order.order_items.length === 0 && !orderItemId) {
    return toLegacyDelivery(order);
  }

  const item = orderItemId
    ? order.order_items.find((entry) => entry.id === orderItemId)
    : order.order_items[0];
  return item ? toDelivery(order, item) : null;
}

async function requireDelivery(
  orderId: string,
  token: string,
  orderItemId: string | undefined
): Promise<AuthorizedVoucherDelivery> {
  const delivery = await getAuthorizedVoucherDelivery(orderId, token, orderItemId);
  if (!delivery) {
    throw new Error("Voucher delivery is not available for this order");
  }
  return delivery;
}

function throwOnEmailFailure(result: VoucherEmailSendResult): void {
  if (!result.ok) {
    throw new Error(
      result.reason === "pdf" ? "Failed to generate voucher PDF" : `Failed to send email: ${result.message}`
    );
  }
}

/**
 * Emails the voucher to its recipient, or with audience "buyer" sends the
 * buyer's copy of a voucher bought for someone else. Callers decide whether a
 * copy is due (deliverVoucher reserves an EMAIL_BUYER_COPY outbox row first).
 * Throws when nothing could be sent.
 */
export async function sendVoucherEmail(
  orderId: string,
  token: string,
  orderItemId?: string,
  audience?: "buyer"
): Promise<void> {
  const delivery = await requireDelivery(orderId, token, orderItemId);
  if (!delivery.recipientEmail) {
    throw new Error("Voucher recipient email is not available");
  }

  if (audience !== "buyer") {
    const html = renderVoucherEmailHtml(delivery);
    throwOnEmailFailure(
      await sendVoucherEmailMessage({
        delivery,
        to: delivery.recipientEmail,
        subject: voucherGiftSubject(delivery),
        html,
        idempotencyKey: getEmailIdempotencyKey(delivery, html),
      })
    );
    return;
  }

  if (delivery.sendTo !== "RECIPIENT") {
    throw new Error("A buyer copy is only sent for vouchers bought for someone else");
  }
  const buyerEmail = delivery.buyerEmail?.trim() ?? "";
  if (!buyerEmail || !isValidEmailAddress(buyerEmail)) {
    throw new Error("Buyer email is not available");
  }
  if (sameEmailAddress(buyerEmail, delivery.recipientEmail)) {
    // The recipient address is the buyer's: the gift email already reached
    // them, so there is no copy to send.
    return;
  }

  const html = renderVoucherEmailHtml(delivery, {
    variant: "buyer_copy",
    recipientEmail: delivery.recipientEmail,
  });
  throwOnEmailFailure(
    await sendVoucherEmailMessage({
      delivery,
      to: buyerEmail,
      subject: voucherBuyerCopySubject(delivery),
      html,
      idempotencyKey: getEmailIdempotencyKey(
        { ...delivery, recipientEmail: buyerEmail },
        html,
        "EMAIL_BUYER_COPY"
      ),
    })
  );
}

/**
 * Builds the wa.me handoff link that opens WhatsApp with the voucher message
 * for its recipient.
 */
export async function sendVoucherWhatsApp(
  orderId: string,
  token: string,
  orderItemId?: string
): Promise<string> {
  const delivery = await requireDelivery(orderId, token, orderItemId);
  if (!delivery.recipientPhone) {
    throw new Error("Voucher recipient phone is not available");
  }

  return generateWhatsAppUrl({
    recipientPhone: delivery.recipientPhone,
    recipientName: delivery.recipientName,
    senderName: delivery.senderName,
    senderMessage: delivery.senderMessage || undefined,
    voucherCode: delivery.voucherCode,
    serviceName: delivery.serviceName,
    serviceDuration: delivery.serviceDuration,
    amount: delivery.amount,
    expiryDate: delivery.expiryDate,
    verifyUrl: `${appUrl()}/verify?code=${encodeURIComponent(delivery.voucherCode)}`,
  });
}
