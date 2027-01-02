/**
 * Voucher Service for Payment Gateway Integration
 * @description Handles voucher creation and delivery after successful payment
 */

import "server-only";

import { getOrderItemsByOrderId } from "@/lib/payment/order-reads";
import { issueOrderVouchers } from "@/lib/payment/voucher-writes";
import {
  claimVoucherDeliveries,
  listVoucherDeliveryChannels,
  markVoucherDeliveryFailed,
  markVoucherDeliveryHandoffRequired,
  markVoucherDeliverySent,
  type VoucherDeliveryChannel,
} from "@/lib/payment/voucherDeliveryOutbox";
import { sendVoucherEmail, sendVoucherWhatsApp } from "@/lib/payment/public-voucher-delivery";
import type {
  OrderItemWithService,
  OrderWithService,
  Voucher,
} from "@/lib/database.types";
import { sameEmailAddress } from "@/lib/email-address";

export interface VoucherCreationResult {
  success: boolean;
  voucherId?: string;
  voucherCode?: string;
  voucherCount?: number;
  error?: string;
}

function getDeliveryChannels(
  deliveryMethod: OrderItemWithService["delivery_method"]
): VoucherDeliveryChannel[] {
  if (deliveryMethod === "BOTH") {
    return ["EMAIL", "WHATSAPP"];
  }
  if (deliveryMethod === "EMAIL" || deliveryMethod === "WHATSAPP") {
    return [deliveryMethod];
  }
  return [];
}

// Buyer copies started with the 040 deploy (21:58 WIB, 27 Nov 2026). Orders
// placed before it never get one, even when a replayed Scalev webhook delivers
// a voucher that was never emailed. An order without a created_at counts as old.
export const BUYER_COPY_CUTOFF = "2026-11-27T14:58:10Z";
const BUYER_COPY_CUTOFF_MS = Date.parse(BUYER_COPY_CUTOFF);

function placedAfterBuyerCopyCutoff(order: OrderWithService): boolean {
  const createdAt = order.created_at ? Date.parse(order.created_at) : Number.NaN;
  return Number.isFinite(createdAt) && createdAt >= BUYER_COPY_CUTOFF_MS;
}

// A voucher bought for someone else also goes to the buyer, unless both
// addresses are the same.
function wantsBuyerCopy(
  order: OrderWithService,
  voucher: Voucher,
  channels: VoucherDeliveryChannel[],
  item: OrderItemWithService
): boolean {
  return (
    item.send_to === "RECIPIENT" &&
    channels.includes("EMAIL") &&
    placedAfterBuyerCopyCutoff(order) &&
    Boolean(order.customer_email?.trim()) &&
    Boolean(voucher.recipient_email?.trim()) &&
    !sameEmailAddress(order.customer_email, voucher.recipient_email)
  );
}

async function deliverVoucher(
  order: OrderWithService,
  voucher: Voucher,
  item: OrderItemWithService
): Promise<void> {
  if (voucher.voided_at) {
    return;
  }

  const channels = getDeliveryChannels(item.delivery_method);
  if (wantsBuyerCopy(order, voucher, channels, item)) {
    // Only a new delivery gets a copy, or a copy that already has a row to
    // retry. Replayed webhooks for orders emailed before this change must
    // not email those buyers now.
    // A failed lookup only skips the copy; the recipient still gets theirs.
    const existing = await listVoucherDeliveryChannels(voucher.id).catch((error) => {
      console.error("[VoucherService] Buyer copy lookup failed, skipping copy:", error);
      return null;
    });
    if (existing && (!existing.includes("EMAIL") || existing.includes("EMAIL_BUYER_COPY"))) {
      channels.push("EMAIL_BUYER_COPY");
    }
  }
  const itemId = item.id;
  const claimed = await claimVoucherDeliveries({
    voucherId: voucher.id,
    channels,
  });

  if (claimed.length === 0) {
    return;
  }

  if (!order.payment_order_id || !order.public_access_token) {
    const credentialsError = new Error(
      "Missing public access credentials for voucher delivery"
    );
    const failedUpdates = await Promise.allSettled(
      claimed.map((delivery) =>
        markVoucherDeliveryFailed(
          delivery.id,
          delivery.claimToken,
          credentialsError
        )
      )
    );
    const failedPersistence = failedUpdates.find(
      (result): result is PromiseRejectedResult => result.status === "rejected"
    );
    if (failedPersistence) {
      throw failedPersistence.reason;
    }
    throw credentialsError;
  }

  await Promise.all(
    claimed.map(async (delivery) => {
      try {
        if (delivery.channel === "EMAIL") {
          await sendVoucherEmail(
            order.payment_order_id!,
            order.public_access_token!,
            itemId
          );
          await markVoucherDeliverySent(delivery.id, delivery.claimToken);
        } else if (delivery.channel === "EMAIL_BUYER_COPY") {
          await sendVoucherEmail(
            order.payment_order_id!,
            order.public_access_token!,
            itemId,
            "buyer"
          );
          await markVoucherDeliverySent(delivery.id, delivery.claimToken);
        } else {
          const handoffUrl = await sendVoucherWhatsApp(
            order.payment_order_id!,
            order.public_access_token!,
            itemId
          );
          await markVoucherDeliveryHandoffRequired(
            delivery.id,
            delivery.claimToken,
            handoffUrl
          );
        }
      } catch (error) {
        if (delivery.channel === "EMAIL_BUYER_COPY") {
          // The copy is extra: a failure is recorded for retry but does not
          // fail the order's delivery.
          console.error("[VoucherService] Buyer copy failed:", error);
          await markVoucherDeliveryFailed(delivery.id, delivery.claimToken, error).catch(
            (persistError) => console.error("[VoucherService] Could not record buyer copy failure:", persistError)
          );
          return;
        }
        await markVoucherDeliveryFailed(delivery.id, delivery.claimToken, error);
        throw error;
      }
    })
  );
}

/**
 * Delivers the vouchers of a paid order. The database issues them when the
 * order completes; calling this again only retries unfinished deliveries.
 */
export async function createVoucherOnPaymentSuccess(
  order: OrderWithService
): Promise<VoucherCreationResult> {
  try {
    const [issued, orderItems] = await Promise.all([
      issueOrderVouchers(order.id),
      getOrderItemsByOrderId(order.id),
    ]);
    if (issued.length === 0) {
      return { success: false, error: "Order has no vouchers to deliver" };
    }

    const itemsById = new Map(orderItems.map((item) => [item.id, item]));

    await Promise.all(
      issued.map((voucher) => {
        const item = itemsById.get(voucher.source_order_item_id ?? "");
        if (!item) {
          throw new Error("Voucher has no matching order item");
        }
        return deliverVoucher(order, voucher, item);
      })
    );

    return {
      success: true,
      voucherId: issued[0].id,
      voucherCode: issued[0].code,
      voucherCount: issued.length,
    };
  } catch (error) {
    console.error("[VoucherService] Error creating voucher:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
}
