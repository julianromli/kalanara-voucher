import {
  type PublicOrderPaymentInstructions,
  type PublicOrderStatusPayload,
  type PublicOrderVoucherPayload,
  type ScalevGatewayPaymentInfo,
  type ScalevNormalizedPaymentStatus,
  type ScalevPaymentIntentResponse,
  type ScalevPaymentSnapshot,
  type ScalevPaymentStatusResponse,
  type ScalevSettlementStatusResponse,
} from "@/lib/scalev/types";
import type {
  OrderItemWithService,
  OrderWithItems,
  OrderWithVoucher,
} from "@/lib/database.types";
import { sortOrderItems } from "@/lib/orderItems";
import {
  voucherFaceValue,
  voucherFaceValueFromOrder,
} from "@/lib/payment/voucher-face-value";
import { DeliveryMethod, SendTo } from "@/lib/types";
import {
  buildScalevPublicOrderUrl,
  sanitizeOrderPaymentUrl,
  sanitizeScalevPublicUrl,
} from "@/lib/scalev/urls";

const PENDING_STATUSES = new Set([
  "unpaid",
  "pending",
  "created",
  "draft",
  "confirmed",
  "in_process",
  "ready",
  "conflict",
]);

const COMPLETED_STATUSES = new Set(["paid", "settled", "completed", "shipped"]);
const FAILED_STATUSES = new Set(["canceled", "cancelled", "expired", "closed", "failed"]);
const REFUNDED_STATUSES = new Set(["refund", "refunded"]);

function firstValidTimestamp(
  ...values: Array<string | null | undefined>
): string | null {
  return values.find(
    (value): value is string =>
      typeof value === "string" &&
      value.trim().length > 0 &&
      Number.isFinite(Date.parse(value))
  ) ?? null;
}

export function normalizeScalevStatus(
  paymentStatus?: string | null,
  orderStatus?: string | null
): ScalevNormalizedPaymentStatus {
  const candidates = [paymentStatus, orderStatus]
    .map((value) => value?.trim().toLowerCase())
    .filter((value): value is string => Boolean(value));

  if (candidates.some((value) => REFUNDED_STATUSES.has(value))) return "REFUNDED";
  if (candidates.some((value) => COMPLETED_STATUSES.has(value))) return "COMPLETED";
  if (candidates.some((value) => FAILED_STATUSES.has(value))) return "FAILED";
  if (candidates.some((value) => PENDING_STATUSES.has(value))) return "PENDING";

  return "PENDING";
}

export function mapScalevPaymentMethodToLocal(
  paymentMethod?: string | null
): "BANK_TRANSFER" | "E_WALLET" | "CREDIT_CARD" {
  const method = paymentMethod?.trim().toLowerCase();

  if (!method) return "BANK_TRANSFER";

  if (method === "card") return "CREDIT_CARD";

  if (method === "va" || method.startsWith("va_") || method === "invoice") {
    return "BANK_TRANSFER";
  }

  return "E_WALLET";
}

function asTrimmedString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : undefined;
}

function isEmvQrPayload(value: string | null | undefined): value is string {
  const trimmed = asTrimmedString(value);
  return Boolean(trimmed && trimmed.startsWith("000201"));
}

function sanitizeQrImageUrl(value: string | null | undefined): string | undefined {
  const trimmed = asTrimmedString(value);
  if (!trimmed) {
    return undefined;
  }

  if (
    /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[a-z0-9+/]+=*$/i.test(
      trimmed
    )
  ) {
    return trimmed;
  }

  try {
    const url = new URL(trimmed);
    if (url.protocol === "https:" || url.protocol === "http:") {
      return trimmed;
    }
  } catch {
    return undefined;
  }

  return undefined;
}

function extractScalevPaymentInstructions(
  payment: ScalevPaymentStatusResponse | null
): PublicOrderPaymentInstructions | undefined {
  const info = payment?.pg_payment_info;
  if (!info) {
    return undefined;
  }

  const xenditQr = info.payment_method?.qr_code;
  const xenditProps = xenditQr?.channel_properties;
  const emvCandidates = [
    xenditProps?.qr_string,
    info.qr_string,
    info.qr_code,
  ];
  const qrString = emvCandidates.find((candidate) => isEmvQrPayload(candidate));

  // Prefer the EMV payload so the public status response stays small.
  // DurianPay via Scalev also sends qr_image_url (often a data: PNG).
  const qrImageUrl = qrString
    ? undefined
    : [info.qr_image_url, info.qr_string]
        .map((candidate) => sanitizeQrImageUrl(candidate))
        .find((candidate): candidate is string => Boolean(candidate));

  if (!qrString && !qrImageUrl) {
    const vaNumber = asTrimmedString(info.va_number);
    if (!vaNumber) {
      return undefined;
    }

    return {
      kind: "va",
      vaNumber,
      bankCode: asTrimmedString(info.bank_code) ?? null,
      vaName: asTrimmedString(info.va_name) ?? null,
      amount: typeof info.amount === "number" ? info.amount : null,
      expiresAt: info.expired_at ?? null,
    };
  }

  return {
    kind: "qris",
    ...(qrString ? { qrString } : {}),
    ...(qrImageUrl ? { qrImageUrl } : {}),
    amount: xenditQr?.amount ?? info.amount ?? null,
    expiresAt: xenditProps?.expires_at ?? info.expired_at ?? null,
    channelCode: xenditQr?.channel_code ?? info.payment_gateway ?? null,
  };
}

/**
 * The payment-intent response carries the same gateway payload that
 * check-payment returns as pg_payment_info, either flat or nested. Reading it
 * here lets create-payment hand the buyer a QR without a second Scalev call.
 */
export function extractPaymentInstructionsFromIntent(
  intent: ScalevPaymentIntentResponse | null | undefined
): PublicOrderPaymentInstructions | undefined {
  if (!intent) {
    return undefined;
  }

  const nested = intent.pg_payment_info;
  const info = (
    nested && typeof nested === "object" ? nested : intent
  ) as ScalevGatewayPaymentInfo;
  const instructions = extractScalevPaymentInstructions({
    pg_payment_info: {
      ...info,
      amount: typeof info.amount === "number" ? info.amount : null,
    },
  });

  return instructions;
}

export function buildPaymentSnapshot(
  payment: ScalevPaymentStatusResponse | null,
  settlement: ScalevSettlementStatusResponse | null
): ScalevPaymentSnapshot {
  const paymentStatus = payment?.payment_status ?? settlement?.payment_status ?? null;
  const orderStatus = payment?.status ?? settlement?.status ?? null;
  const providerEventAt = firstValidTimestamp(
    payment?.settled_time ??
    undefined,
    settlement?.settled_time,
    payment?.paid_time,
    settlement?.paid_time,
    payment?.conflict_time,
    settlement?.conflict_time,
    payment?.unpaid_time,
    settlement?.unpaid_time,
    payment?.last_updated_at,
    settlement?.last_updated_at
  );

  return {
    orderPk: payment?.id ?? settlement?.id ?? null,
    orderId: payment?.order_id ?? settlement?.order_id ?? null,
    pgReferenceId:
      payment?.pg_reference_id ?? settlement?.pg_reference_id ?? null,
    paymentLink:
      sanitizeScalevPublicUrl(payment?.invoice_url) ??
      sanitizeScalevPublicUrl(payment?.payment_link) ??
      buildScalevPublicOrderUrl(payment?.secret_slug) ??
      null,
    paymentInstructions: extractScalevPaymentInstructions(payment),
    paymentMethod: payment?.payment_method ?? null,
    subPaymentMethod: payment?.sub_payment_method ?? null,
    rawPaymentStatus: paymentStatus,
    rawStatus: orderStatus,
    providerEventAt,
    normalizedStatus: normalizeScalevStatus(paymentStatus, orderStatus),
  };
}

function buildVoucherPayloadFromOrderItem(
  order: OrderWithItems,
  item: OrderItemWithService
): PublicOrderVoucherPayload | null {
  const voucher = item.vouchers;
  if (!voucher) {
    return null;
  }

  const recipientPhone =
    item.send_to === "RECIPIENT"
      ? item.recipient_phone || ""
      : order.customer_phone;

  return {
    voucherCode: voucher.code,
    paymentOrderId: order.payment_order_id || "",
    recipientName: item.recipient_name,
    recipientEmail: item.recipient_email,
    recipientPhone,
    senderName: order.customer_name,
    senderMessage: item.sender_message,
    serviceName: item.services?.name || "Layanan Spa",
    serviceDuration: item.services?.duration || 60,
    amount: voucherFaceValue(item),
    expiryDate: voucher.expiry_date,
    deliveryMethod: item.delivery_method as DeliveryMethod,
    sendTo: item.send_to as SendTo,
  };
}

function buildLegacyVoucherPayload(
  order: OrderWithVoucher
): PublicOrderVoucherPayload | undefined {
  const voucher = order.vouchers;
  if (!voucher) {
    return undefined;
  }

  return {
    voucherCode: voucher.code,
    paymentOrderId: order.payment_order_id || "",
    recipientName: order.recipient_name || "",
    recipientEmail: order.recipient_email,
    recipientPhone: order.recipient_phone || "",
    senderName: order.customer_name,
    senderMessage: order.sender_message,
    serviceName: voucher.services?.name || "Layanan Spa",
    serviceDuration: voucher.services?.duration || 60,
    amount: voucherFaceValueFromOrder(order),
    expiryDate: voucher.expiry_date,
    deliveryMethod: order.delivery_method as DeliveryMethod,
    sendTo: order.send_to as SendTo,
  };
}

export function buildPublicOrderStatus(
  order: OrderWithVoucher,
  paymentInstructions?: PublicOrderPaymentInstructions
): PublicOrderStatusPayload {
  const voucher = order.vouchers;
  const status =
    order.payment_status === "COMPLETED" && voucher
      ? "completed"
      : order.payment_status === "FAILED" || order.payment_status === "REFUNDED"
        ? "failed"
        : "pending";
  const legacyVoucher = buildLegacyVoucherPayload(order);

  return {
    status,
    orderId: order.payment_order_id || order.id,
    paymentStatus: order.payment_status,
    paymentMethod: order.scalev_payment_method || order.payment_type,
    provider: order.payment_provider,
    paymentLink: sanitizeOrderPaymentUrl(
      order.payment_link,
      order.payment_provider
    ),
    paymentInstructions,
    message:
      status === "pending"
        ? "Pembayaran masih diverifikasi."
        : status === "failed"
          ? "Pembayaran tidak berhasil diproses."
          : undefined,
    voucher: legacyVoucher,
    vouchers: legacyVoucher ? [legacyVoucher] : [],
    orderDetails: {
      customerName: order.customer_name,
      customerEmail: order.customer_email,
      customerPhone: order.customer_phone,
      subtotalAmount: order.subtotal_amount,
      discountAmount: order.discount_amount,
      discountCode: order.discount_code,
      totalAmount: order.total_amount,
      createdAt: order.created_at,
      items: [
        {
          serviceName: order.vouchers?.services?.name || order.services?.name || "Layanan Spa",
          quantity: 1,
          originalPrice: order.subtotal_amount,
          price: order.total_amount,
        },
      ],
    },
  };
}

export function buildPublicOrderStatusWithItems(
  order: OrderWithItems,
  paymentInstructions?: PublicOrderPaymentInstructions
): PublicOrderStatusPayload {
  const orderedItems = sortOrderItems(order.order_items);
  const vouchers = orderedItems
    .map((item) => buildVoucherPayloadFromOrderItem(order, item))
    .filter((item): item is PublicOrderVoucherPayload => Boolean(item));
  const expectedVoucherCount = orderedItems.length;
  const isComplete =
    order.payment_status === "COMPLETED" &&
    expectedVoucherCount > 0 &&
    vouchers.length === expectedVoucherCount;
  const status = isComplete
    ? "completed"
    : order.payment_status === "FAILED" || order.payment_status === "REFUNDED"
      ? "failed"
      : "pending";

  return {
    status,
    orderId: order.payment_order_id || order.id,
    paymentStatus: order.payment_status,
    paymentMethod: order.scalev_payment_method || order.payment_type,
    provider: order.payment_provider,
    paymentLink: sanitizeOrderPaymentUrl(
      order.payment_link,
      order.payment_provider
    ),
    paymentInstructions,
    message:
      status === "pending"
        ? "Pembayaran masih diverifikasi."
        : status === "failed"
          ? "Pembayaran tidak berhasil diproses."
          : undefined,
    voucher: vouchers[0],
    vouchers,
    orderDetails: {
      customerName: order.customer_name,
      customerEmail: order.customer_email,
      customerPhone: order.customer_phone,
      subtotalAmount: order.subtotal_amount,
      discountAmount: order.discount_amount,
      discountCode: order.discount_code,
      totalAmount: order.total_amount,
      createdAt: order.created_at,
      items: orderedItems.map(item => ({
        serviceName: item.services?.name || "Layanan Spa",
        quantity: 1,
        originalPrice: item.original_unit_price,
        price: item.unit_price,
      })),
    },
  };
}
