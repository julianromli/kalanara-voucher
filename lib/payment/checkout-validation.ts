import {
  CHECKOUT_MAX_ITEMS,
  CHECKOUT_MESSAGE_MAX_LENGTH,
  CHECKOUT_NAME_MAX_LENGTH,
  exceedsLength,
} from "@/lib/checkout/limits";
import { parsePhone } from "@/lib/phone";
import {
  isScalevPaymentMethod,
  isScalevVABankCode,
  type ScalevCheckoutLineItem,
  type ScalevPaymentMethod,
  type ScalevVABankCode,
} from "@/lib/scalev/types";
import { isValidEmailAddress } from "@/lib/email-address";
import { DeliveryMethod, SendTo } from "@/lib/types";

export interface ValidatedCheckoutLineItem extends ScalevCheckoutLineItem {
  customerName: string;
  customerEmail: string;
  customerPhone: string;
}

export interface ValidatedCheckoutRequest {
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  discountCode?: string;
  expectedSubtotal?: number;
  paymentMethod?: ScalevPaymentMethod;
  subPaymentMethod?: ScalevVABankCode;
  lineItems: ValidatedCheckoutLineItem[];
}

type CheckoutCustomer = Pick<
  ValidatedCheckoutRequest,
  "customerName" | "customerEmail" | "customerPhone"
>;

function getOptionalString(value: unknown) {
  if (typeof value !== "string") {
    return undefined;
  }

  const normalized = value.trim();
  return normalized ? normalized : undefined;
}

function isDeliveryMethod(value: string): value is DeliveryMethod {
  return Object.values(DeliveryMethod).includes(value as DeliveryMethod);
}

function isSendTo(value: string): value is SendTo {
  return Object.values(SendTo).includes(value as SendTo);
}

function normalizeLineItem(
  value: unknown,
  customer: CheckoutCustomer
): ValidatedCheckoutLineItem | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const data = value as Record<string, unknown>;
  const serviceId = getOptionalString(data.serviceId);
  const recipientName = getOptionalString(data.recipientName);
  const deliveryMethod = getOptionalString(data.deliveryMethod);
  const sendTo = getOptionalString(data.sendTo);

  if (
    !serviceId ||
    !recipientName ||
    !deliveryMethod ||
    !sendTo ||
    !isDeliveryMethod(deliveryMethod) ||
    deliveryMethod === DeliveryMethod.WHATSAPP ||
    !isSendTo(sendTo)
  ) {
    return null;
  }

  const recipientEmail = getOptionalString(data.recipientEmail);
  if (recipientEmail && !isValidEmailAddress(recipientEmail)) {
    return null;
  }

  // An invalid phone is dropped. When delivery needs it,
  // hasRequiredDeliveryTarget then rejects the checkout.
  return {
    ...customer,
    serviceId,
    recipientName,
    recipientEmail,
    recipientPhone: parsePhone(getOptionalString(data.recipientPhone)) ?? undefined,
    senderMessage: getOptionalString(data.senderMessage),
    deliveryMethod,
    sendTo,
  };
}

function hasInvalidRecipientDetails(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const data = value as Record<string, unknown>;
  const recipientEmail = getOptionalString(data.recipientEmail);
  return (
    (Boolean(recipientEmail) && !isValidEmailAddress(recipientEmail!)) ||
    exceedsLength(getOptionalString(data.recipientName) ?? "", CHECKOUT_NAME_MAX_LENGTH) ||
    exceedsLength(getOptionalString(data.senderMessage) ?? "", CHECKOUT_MESSAGE_MAX_LENGTH)
  );
}

function hasRequiredDeliveryTarget(lineItem: ValidatedCheckoutLineItem) {
  const requiresRecipientPhone =
    lineItem.sendTo === SendTo.RECIPIENT &&
    (lineItem.deliveryMethod === DeliveryMethod.WHATSAPP ||
      lineItem.deliveryMethod === DeliveryMethod.BOTH);
  const requiresRecipientEmail =
    lineItem.sendTo === SendTo.RECIPIENT &&
    (lineItem.deliveryMethod === DeliveryMethod.EMAIL ||
      lineItem.deliveryMethod === DeliveryMethod.BOTH);

  return (
    (!requiresRecipientPhone || Boolean(lineItem.recipientPhone)) &&
    (!requiresRecipientEmail || Boolean(lineItem.recipientEmail))
  );
}

export function validateCheckoutRequest(
  body: unknown
): ValidatedCheckoutRequest | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }

  const data = body as Record<string, unknown>;
  const customerName = getOptionalString(data.customerName);
  const customerEmail = getOptionalString(data.customerEmail);
  const customerPhone = parsePhone(getOptionalString(data.customerPhone));
  const paymentMethodValue = getOptionalString(data.paymentMethod);
  if (
    !customerName ||
    exceedsLength(customerName, CHECKOUT_NAME_MAX_LENGTH) ||
    !customerEmail ||
    !isValidEmailAddress(customerEmail) ||
    !customerPhone ||
    (paymentMethodValue !== undefined &&
      !isScalevPaymentMethod(paymentMethodValue))
  ) {
    return null;
  }
  const paymentMethod = paymentMethodValue as ScalevPaymentMethod | undefined;

  const customer = {
    customerName,
    customerEmail,
    customerPhone,
  };
  // A bad recipient email, or a name or message that is too long, rejects
  // the whole checkout, never just its item.
  const rawLineItems = Array.isArray(data.lineItems) ? data.lineItems : [data];
  if (
    rawLineItems.length > CHECKOUT_MAX_ITEMS ||
    rawLineItems.some(hasInvalidRecipientDetails)
  ) {
    return null;
  }
  const lineItems = Array.isArray(data.lineItems)
    ? data.lineItems
        .map((item) => normalizeLineItem(item, customer))
        .filter((item): item is ValidatedCheckoutLineItem => Boolean(item))
    : [];
  const legacyLineItem =
    lineItems.length === 0 ? normalizeLineItem(data, customer) : null;
  const normalizedLineItems =
    lineItems.length > 0 ? lineItems : legacyLineItem ? [legacyLineItem] : [];

  if (
    normalizedLineItems.length === 0 ||
    normalizedLineItems.some((item) => !hasRequiredDeliveryTarget(item))
  ) {
    return null;
  }

  const subPaymentMethod =
    typeof data.subPaymentMethod === "string"
      ? data.subPaymentMethod
      : undefined;
  if (
    paymentMethod === "va" &&
    (!subPaymentMethod || !isScalevVABankCode(subPaymentMethod))
  ) {
    return null;
  }

  return {
    ...customer,
    lineItems: normalizedLineItems,
    discountCode: getOptionalString(data.discountCode),
    ...(typeof data.expectedSubtotal === "number" && Number.isFinite(data.expectedSubtotal)
      ? { expectedSubtotal: data.expectedSubtotal }
      : {}),
    paymentMethod,
    subPaymentMethod:
      paymentMethod === "va" && subPaymentMethod
        ? (subPaymentMethod as ScalevVABankCode)
        : undefined,
  };
}
