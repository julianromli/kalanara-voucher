"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  type Control,
  type SubmitErrorHandler,
  type UseFormReturn,
  useFieldArray,
  useForm,
  useWatch,
} from "react-hook-form";
import { ShoppingBag, Trash2 } from "lucide-react";
import { CheckoutLoadingSkeleton } from "@/app/checkout/[id]/loading";
import {
  CheckoutFormLayout,
  CheckoutShell,
} from "@/components/checkout/checkout-shell";
import { CustomerFields } from "@/components/checkout/customer-fields";
import { VoucherDeliveryFields } from "@/components/checkout/voucher-delivery-fields";
import { Button } from "@/components/ui/button";
import { useToast } from "@/context/ToastContext";
import { useCheckoutSubmit } from "@/hooks/use-checkout-submit";
import { useScreenReaderAnnouncement } from "@/hooks/use-screen-reader-announcement";
import { formatCurrency } from "@/lib/constants";
import {
  buildCheckoutLineItem,
  getContactVisibility,
  getDeliveryMethodSummary,
  getSendToSummary,
  resolveCheckoutRecipientName,
} from "@/lib/checkout/client";
import {
  customerEmailRules,
  customerNameRules,
  customerPhoneRules,
  customerRequestFields,
  recipientEmailRules,
  recipientNameRules,
  recipientPhoneRules,
  senderMessageRules,
} from "@/lib/checkout/form-rules";
import {
  CHECKOUT_MAX_ITEMS,
  CHECKOUT_TOO_MANY_ITEMS_MESSAGE,
} from "@/lib/checkout/limits";
import type { ScalevCheckoutConfig } from "@/lib/scalev/types";
import { sameEmailAddress } from "@/lib/email-address";
import { DeliveryMethod, SendTo } from "@/lib/types";
import { type CartItem, type CartPriceUpdate, useCartHydrated, useCartStore } from "@/store/cart-store";
import { PromoCountdown } from "@/components/promo-countdown";

interface CartRecipientForm {
  cartItemId: string;
  serviceId: string;
  recipientName: string;
  recipientEmail?: string;
  recipientPhone?: string;
  senderMessage: string;
  sendTo: SendTo;
  deliveryMethod: DeliveryMethod;
}

interface CartCheckoutForm {
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  sameRecipient: boolean;
  lineItems: CartRecipientForm[];
}

interface CartCheckoutClientProps {
  initialPaymentConfig: ScalevCheckoutConfig;
  /** Promo end time for the countdown notice; null hides it. */
  promoEndAt?: string | null;
  /** Prices in effect now, to replace stale saved ones. */
  currentPrices?: CartPriceUpdate[];
}

type CartForm = UseFormReturn<CartCheckoutForm>;

/** The recipient fields that "same recipient" copies from Voucher 1. */
const SHARED_RECIPIENT_FIELDS = [
  "recipientName",
  "recipientEmail",
  "recipientPhone",
  "senderMessage",
  "sendTo",
  "deliveryMethod",
] as const;

function pickRecipientFields(item: CartRecipientForm) {
  return Object.fromEntries(
    SHARED_RECIPIENT_FIELDS.map((key) => [key, item[key]])
  ) as Pick<CartRecipientForm, (typeof SHARED_RECIPIENT_FIELDS)[number]>;
}

function copyRecipientFields(
  form: CartForm,
  fromIndex: number,
  toIndex: number
) {
  const source = form.getValues(`lineItems.${fromIndex}`);
  for (const key of SHARED_RECIPIENT_FIELDS) {
    form.setValue(`lineItems.${toIndex}.${key}`, source[key]);
  }
}

export function CartCheckoutClient({
  initialPaymentConfig,
  promoEndAt,
  currentPrices,
}: CartCheckoutClientProps) {
  // The saved cart loads after mount; until then show the checkout skeleton
  // rather than a flash of "Keranjang masih kosong".
  const isHydrated = useCartHydrated();
  const hasItems = useCartStore((state) => state.items.length > 0);
  const syncPrices = useCartStore((state) => state.syncPrices);

  useEffect(() => {
    if (isHydrated && currentPrices) syncPrices(currentPrices);
  }, [isHydrated, currentPrices, syncPrices]);

  if (!isHydrated) {
    return <CheckoutLoadingSkeleton />;
  }

  if (!hasItems) {
    return (
      <div className="min-h-screen bg-background px-4 py-12">
        <div className="mx-auto max-w-xl rounded-2xl border border-border bg-card p-8 text-center shadow-spa">
          <ShoppingBag className="mx-auto mb-4 size-12 text-muted-foreground" />
          <h1 className="font-sans text-2xl font-semibold text-foreground">Keranjang masih kosong</h1>
          <p className="mt-3 text-muted-foreground">Tambahkan voucher dari katalog sebelum melanjutkan checkout.</p>
          <Button asChild className="mt-6 bg-primary text-primary-foreground hover:bg-primary/90">
            <Link href="/#services">Pilih Voucher</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <CartCheckoutFormView
      initialPaymentConfig={initialPaymentConfig}
      promoEndAt={promoEndAt}
    />
  );
}

function lineItemDefaults(item: CartItem): CartRecipientForm {
  return {
    cartItemId: item.id,
    serviceId: item.service.id,
    recipientName: "",
    recipientEmail: "",
    recipientPhone: "",
    senderMessage: "",
    sendTo: SendTo.PURCHASER,
    deliveryMethod: DeliveryMethod.EMAIL,
  };
}

function CartCheckoutFormView({
  initialPaymentConfig,
  promoEndAt,
}: CartCheckoutClientProps) {
  const { showToast } = useToast();
  const { announcementRef, announce } = useScreenReaderAnnouncement();
  const items = useCartStore((state) => state.items);
  const removeItem = useCartStore((state) => state.removeItem);
  const startPendingCheckout = useCartStore((state) => state.startPendingCheckout);
  // The form starts from the cart as it is on mount; removing a voucher
  // updates both the cart and the field array (see handleRemoveItem).
  const [defaultValues] = useState<CartCheckoutForm>(() => ({
    customerName: "",
    customerEmail: "",
    customerPhone: "",
    sameRecipient: false,
    lineItems: items.map(lineItemDefaults),
  }));
  const form = useForm<CartCheckoutForm>({ defaultValues, mode: "onBlur" });
  const {
    control,
    register,
    handleSubmit,
    getValues,
    setError,
    setFocus,
    formState: { errors },
  } = form;
  const { fields, remove } = useFieldArray({ control, name: "lineItems" });
  const [sameRecipient, customerEmail, customerPhone] = useWatch({
    control,
    name: ["sameRecipient", "customerEmail", "customerPhone"],
  });

  const totalAmount = items.reduce((sum, item) => sum + item.service.price, 0);
  const checkout = useCheckoutSubmit({
    initialPaymentConfig,
    baseTotal: totalAmount,
    customerEmail,
    customerPhone,
    serviceIds: items.map((item) => item.service.id),
    errorLabel: "Cart checkout error",
    onRejectedEmail: (email, message) => {
      const values = getValues();
      const fields: Array<"customerEmail" | `lineItems.${number}.recipientEmail`> = [];
      if (sameEmailAddress(values.customerEmail, email)) fields.push("customerEmail");
      values.lineItems.forEach((item, index) => {
        // Followers of Voucher 1 show its fields, so only Voucher 1 gets the error.
        if (values.sameRecipient && index > 0) return;
        if (sameEmailAddress(item.recipientEmail, email)) {
          fields.push(`lineItems.${index}.recipientEmail`);
        }
      });
      fields.forEach((field) => setError(field, { type: "server", message }));
      if (fields[0]) setFocus(fields[0]);
    },
  });

  const handleSameRecipientChange = (checked: boolean) => {
    if (!checked) {
      // Followers were showing Voucher 1's data; start their own fields from
      // it so turning the option off does not blank them.
      for (let index = 1; index < fields.length; index += 1) {
        copyRecipientFields(form, 0, index);
      }
    }
    if (fields.length > 1) {
      announce(
        checked
          ? "Voucher kedua dan seterusnya sekarang mengikuti Voucher 1."
          : "Setiap voucher sekarang bisa diedit secara terpisah.",
      );
    }
  };

  const handleRemoveItem = (index: number, cartItemId: string) => {
    if (index === 0 && getValues("sameRecipient") && fields.length > 1) {
      // Voucher 2 becomes Voucher 1: keep the data the others follow.
      copyRecipientFields(form, 0, 1);
    }
    remove(index);
    removeItem(cartItemId);
    showToast("Voucher dihapus dari keranjang.", "info");
  };

  const tooManyItems = fields.length > CHECKOUT_MAX_ITEMS;

  const onSubmit = async (data: CartCheckoutForm) => {
    if (data.lineItems.length > CHECKOUT_MAX_ITEMS) {
      showToast(CHECKOUT_TOO_MANY_ITEMS_MESSAGE, "error");
      return;
    }

    const primary = data.lineItems[0];
    const lineItems = data.lineItems.map((item, index) =>
      data.sameRecipient && index > 0 && primary
        ? { ...item, ...pickRecipientFields(primary) }
        : item,
    );

    await checkout.submitCheckout(
      {
        ...customerRequestFields(data),
        lineItems: lineItems.map((item) =>
          buildCheckoutLineItem({
            ...item,
            recipientName: resolveCheckoutRecipientName(
              item.recipientName,
              data.customerName,
              item.sendTo,
            ),
          }),
        ),
      },
      (result) =>
        startPendingCheckout(
          result.paymentOrderId,
          lineItems.map((item) => item.cartItemId),
        ),
    );
  };

  const onInvalid: SubmitErrorHandler<CartCheckoutForm> = (submitErrors) => {
    if (submitErrors.customerName) {
      setFocus("customerName");
      return;
    }

    const lineItemErrors = submitErrors.lineItems;
    const firstLineItemIndex = Array.isArray(lineItemErrors)
      ? lineItemErrors.findIndex((lineItemError) => Boolean(lineItemError))
      : -1;
    if (firstLineItemIndex >= 0) {
      setFocus(`lineItems.${firstLineItemIndex}.recipientName`);
    }
  };

  return (
    <CheckoutShell
      title="Checkout Keranjang"
      description="Isi data kamu, lalu bayar sekali untuk semua voucher."
      announcementRef={announcementRef}
      notice={
        promoEndAt ? <PromoCountdown endAt={promoEndAt} variant="notice" className="mt-5" /> : null
      }
    >
      <CheckoutFormLayout
        checkout={checkout}
        idPrefix="cart"
        ariaLabel="Form checkout keranjang voucher"
        onSubmit={handleSubmit(onSubmit, onInvalid)}
        discountHint="Berlaku untuk total checkout."
        summary={
          <>
            <h2 className="text-lg font-semibold text-foreground">Ringkasan Pesanan</h2>
            <p className="mt-2 text-xs font-medium uppercase leading-relaxed tracking-[0.06em] text-muted-foreground">
              {items.length} voucher terpisah
            </p>
            {tooManyItems ? (
              <p className="mt-3 text-sm text-destructive" role="alert">
                {CHECKOUT_TOO_MANY_ITEMS_MESSAGE}
              </p>
            ) : null}
            <div className="my-6 space-y-4">
              {items.map((item) => (
                <div key={item.id} className="flex justify-between gap-4 text-sm">
                  <span className="line-clamp-2 text-muted-foreground">{item.service.name}</span>
                  <span className="font-medium text-foreground">{formatCurrency(item.service.price)}</span>
                </div>
              ))}
            </div>
          </>
        }
      >
        <CustomerFields
          idPrefix="cart"
          nameRegistration={register("customerName", customerNameRules)}
          emailRegistration={register("customerEmail", customerEmailRules)}
          phoneRegistration={register("customerPhone", customerPhoneRules)}
          errors={{
            name: errors.customerName,
            email: errors.customerEmail,
            phone: errors.customerPhone,
          }}
        />

        <section className="rounded-2xl border border-border bg-card p-4 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
              <ShoppingBag size={20} aria-hidden="true" /> Detail voucher
            </h2>
            <label
              htmlFor="cart-same-recipient"
              className="flex items-center gap-2 rounded-full border border-border px-3 py-2 text-sm text-foreground"
            >
              <input
                id="cart-same-recipient"
                type="checkbox"
                {...register("sameRecipient", {
                  onChange: (event: { target: { checked: boolean } }) =>
                    handleSameRecipientChange(event.target.checked),
                })}
              />
              Pakai data yang sama untuk semua voucher
            </label>
          </div>
          {sameRecipient ? (
            <p className="mt-3 text-sm text-muted-foreground">
              Semua voucher mengikuti voucher pertama.
            </p>
          ) : null}

          <div className="mt-6 space-y-5">
            {fields.map((field, index) => {
              const cartItem = items.find((item) => item.id === field.cartItemId);
              if (!cartItem) {
                return null;
              }

              const isFollowingPrimary = sameRecipient && index > 0;

              return (
                <div
                  key={field.id}
                  className={`rounded-2xl border p-4 ${
                    isFollowingPrimary ? "border-border/80 bg-muted/35" : "border-border bg-background"
                  }`}
                >
                  <div className="flex gap-4">
                    <div className="relative size-20 shrink-0 overflow-hidden rounded-lg bg-muted">
                      {cartItem.service.image ? (
                        <Image
                          src={cartItem.service.image}
                          alt={cartItem.service.name}
                          fill
                          sizes="80px"
                          className="object-cover"
                        />
                      ) : null}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-medium text-foreground">{cartItem.service.name}</h3>
                        {sameRecipient && index === 0 ? (
                          <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
                            Data utama penerima
                          </span>
                        ) : null}
                        {isFollowingPrimary ? (
                          <span className="rounded-full bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground">
                            Mengikuti Voucher 1
                          </span>
                        ) : null}
                      </div>
                      <p className="text-sm text-muted-foreground">{cartItem.service.duration} menit</p>
                      <p className="mt-1 font-semibold text-foreground">
                        {formatCurrency(cartItem.service.price)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleRemoveItem(index, field.cartItemId)}
                      aria-label={`Hapus ${cartItem.service.name} dari keranjang`}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                  </div>

                  {isFollowingPrimary ? (
                    <FollowerRecipientSummary control={control} />
                  ) : (
                    <CartLineItemFields
                      form={form}
                      index={index}
                      idPrefix={`cart-voucher-${field.id}`}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </CheckoutFormLayout>
    </CheckoutShell>
  );
}

/**
 * Editable recipient fields for one cart voucher. It watches only its own
 * send-to and delivery choice, so typing elsewhere does not re-render it.
 */
function CartLineItemFields({
  form,
  index,
  idPrefix,
}: {
  form: CartForm;
  index: number;
  idPrefix: string;
}) {
  const {
    control,
    register,
    getValues,
    setValue,
    formState: { errors },
  } = form;
  const [sendTo, deliveryMethod] = useWatch({
    control,
    name: [`lineItems.${index}.sendTo`, `lineItems.${index}.deliveryMethod`],
  });
  const { showRecipientPhone, showRecipientEmail } = getContactVisibility(sendTo, deliveryMethod);
  const itemErrors = errors.lineItems?.[index];

  return (
    <div className="mt-5">
      <VoucherDeliveryFields
        idPrefix={idPrefix}
        sendTo={sendTo}
        deliveryMethod={deliveryMethod}
        defaultMessageOpen={Boolean(getValues(`lineItems.${index}.senderMessage`)?.trim())}
        registerSendTo={() => register(`lineItems.${index}.sendTo`, { required: true })}
        recipientNameRegistration={register(`lineItems.${index}.recipientName`, recipientNameRules(sendTo))}
        recipientNameError={itemErrors?.recipientName}
        senderMessageRegistration={register(`lineItems.${index}.senderMessage`, {
          // A hidden follower is replaced by Voucher 1's data on submit.
          validate: (value) =>
            (index > 0 && getValues("sameRecipient")) || senderMessageRules.validate(value),
        })}
        senderMessageError={itemErrors?.senderMessage}
        recipientPhoneRegistration={register(
          `lineItems.${index}.recipientPhone`,
          recipientPhoneRules(showRecipientPhone),
        )}
        recipientPhoneError={itemErrors?.recipientPhone}
        recipientEmailRegistration={register(
          `lineItems.${index}.recipientEmail`,
          recipientEmailRules(showRecipientEmail),
        )}
        recipientEmailError={itemErrors?.recipientEmail}
        showRecipientPhone={showRecipientPhone}
        showRecipientEmail={showRecipientEmail}
        onIncludeWhatsAppChange={(includeWhatsApp) =>
          setValue(
            `lineItems.${index}.deliveryMethod`,
            includeWhatsApp ? DeliveryMethod.BOTH : DeliveryMethod.EMAIL,
            { shouldValidate: true },
          )
        }
      />
    </div>
  );
}

/** Read-only view of Voucher 1's recipient data for a voucher that follows it. */
function FollowerRecipientSummary({ control }: { control: Control<CartCheckoutForm> }) {
  const primary = useWatch({ control, name: "lineItems.0" });
  if (!primary) {
    return null;
  }

  const { showRecipientPhone, showRecipientEmail } = getContactVisibility(
    primary.sendTo,
    primary.deliveryMethod,
  );

  return (
    <div className="mt-5 space-y-3 rounded-xl border border-border/70 bg-background/80 p-4">
      <div className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <p className="text-muted-foreground">Nama Penerima</p>
          <p className="font-medium text-foreground">
            {primary.recipientName || "Mengikuti Voucher 1"}
          </p>
        </div>
        <div>
          <p className="text-muted-foreground">Kirim Voucher Ke</p>
          <p className="font-medium text-foreground">{getSendToSummary(primary.sendTo)}</p>
        </div>
        <div>
          <p className="text-muted-foreground">Cara Kirim</p>
          <p className="font-medium text-foreground">
            {getDeliveryMethodSummary(primary.deliveryMethod)}
          </p>
        </div>
        {showRecipientPhone ? (
          <div>
            <p className="text-muted-foreground">WhatsApp Penerima</p>
            <p className="font-medium text-foreground">{primary.recipientPhone || "-"}</p>
          </div>
        ) : null}
        {showRecipientEmail ? (
          <div>
            <p className="text-muted-foreground">Email Penerima</p>
            <p className="font-medium text-foreground">{primary.recipientEmail || "-"}</p>
          </div>
        ) : null}
      </div>
      {primary.senderMessage ? (
        <div>
          <p className="text-sm text-muted-foreground">Pesan untuk Penerima</p>
          <p className="mt-1 text-sm text-foreground">{primary.senderMessage}</p>
        </div>
      ) : null}
    </div>
  );
}
