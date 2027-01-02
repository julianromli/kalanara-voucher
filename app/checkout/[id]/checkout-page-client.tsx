"use client";

import Image from "next/image";
import { type SubmitErrorHandler, useForm, useWatch } from "react-hook-form";
import { Gift } from "lucide-react";
import {
  CheckoutFormLayout,
  CheckoutShell,
} from "@/components/checkout/checkout-shell";
import { CustomerFields } from "@/components/checkout/customer-fields";
import { VoucherDeliveryFields } from "@/components/checkout/voucher-delivery-fields";
import { useCheckoutSubmit } from "@/hooks/use-checkout-submit";
import { useScreenReaderAnnouncement } from "@/hooks/use-screen-reader-announcement";
import {
  buildCheckoutLineItem,
  buildConditionalFieldAnnouncement,
  getContactVisibility,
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
import type { ScalevCheckoutConfig } from "@/lib/scalev/types";
import { PromoCountdown } from "@/components/promo-countdown";
import { sameEmailAddress } from "@/lib/email-address";
import { DeliveryMethod, SendTo, type Service } from "@/lib/types";

interface CheckoutPageClientProps {
  service: Service;
  initialPaymentConfig: ScalevCheckoutConfig;
  /** Promo end time for the countdown notice; null hides it. */
  promoEndAt?: string | null;
}

interface CheckoutForm {
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  recipientName: string;
  recipientEmail?: string;
  recipientPhone?: string;
  senderMessage: string;
  sendTo: SendTo;
  deliveryMethod: DeliveryMethod;
}

export function CheckoutPageClient({
  service,
  initialPaymentConfig,
  promoEndAt,
}: CheckoutPageClientProps) {
  const { announcementRef, announce } = useScreenReaderAnnouncement();
  const {
    control,
    register,
    handleSubmit,
    getValues,
    clearErrors,
    setError,
    setFocus,
    setValue,
    formState: { errors },
  } = useForm<CheckoutForm>({
    defaultValues: {
      sendTo: SendTo.PURCHASER,
      deliveryMethod: DeliveryMethod.EMAIL,
      recipientName: "",
      recipientPhone: "",
      recipientEmail: "",
      senderMessage: "",
      customerName: "",
      customerEmail: "",
      customerPhone: "",
    },
    mode: "onBlur",
  });

  const [sendTo, deliveryMethod, customerEmail, customerPhone] = useWatch({
    control,
    name: ["sendTo", "deliveryMethod", "customerEmail", "customerPhone"],
  });
  const { showRecipientPhone, showRecipientEmail } = getContactVisibility(
    sendTo,
    deliveryMethod
  );
  const checkout = useCheckoutSubmit({
    initialPaymentConfig,
    baseTotal: service.price,
    customerEmail,
    customerPhone,
    serviceIds: [service.id],
    errorLabel: "Scalev checkout error",
    onRejectedEmail: (email, message) => {
      const fields = (["customerEmail", "recipientEmail"] as const).filter(
        (field) => sameEmailAddress(getValues(field), email)
      );
      fields.forEach((field) => setError(field, { type: "server", message }));
      if (fields[0]) setFocus(fields[0]);
    },
  });

  // Runs when the buyer changes who the voucher is for or how it is sent:
  // stale recipient errors go, and screen readers hear which fields appeared.
  const handleConditionalFieldsChange = (
    nextSendTo: SendTo,
    nextDeliveryMethod: DeliveryMethod
  ) => {
    clearErrors(["recipientPhone", "recipientEmail"]);
    announce(buildConditionalFieldAnnouncement(nextSendTo, nextDeliveryMethod));
  };

  const onSubmit = async (data: CheckoutForm) => {
    const lineItem = buildCheckoutLineItem({
      serviceId: service.id,
      ...data,
      recipientName: resolveCheckoutRecipientName(
        data.recipientName,
        data.customerName,
        data.sendTo
      ),
    });
    await checkout.submitCheckout({
      ...lineItem,
      ...customerRequestFields(data),
    });
  };

  const onInvalid: SubmitErrorHandler<CheckoutForm> = (submitErrors) => {
    const firstField = Object.keys(submitErrors)[0] as
      | keyof CheckoutForm
      | undefined;
    if (firstField) setFocus(firstField);
  };

  return (
    <CheckoutShell
      title="Selesaikan Pembelian"
      description="Isi data kamu, lalu lanjut ke pembayaran."
      announcementRef={announcementRef}
      notice={
        promoEndAt ? <PromoCountdown endAt={promoEndAt} variant="notice" className="mt-5" /> : null
      }
    >
      <CheckoutFormLayout
        checkout={checkout}
        idPrefix="checkout"
        ariaLabel="Form checkout voucher"
        onSubmit={handleSubmit(onSubmit, onInvalid)}
        discountHint="Satu kode per checkout."
        summary={
          <>
            <h2 className="text-lg font-semibold text-foreground">
              Ringkasan Pesanan
            </h2>
            <p className="mt-2 text-xs font-medium uppercase tracking-[0.06em] leading-relaxed text-muted-foreground text-pretty">
              1. Isi data 2. Bayar 3. Voucher dikirim
            </p>
            <div className="my-6 flex gap-4">
              <div className="relative size-20 overflow-hidden rounded-lg bg-muted">
                <Image
                  src={
                    service.image ||
                    "https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=200&q=80"
                  }
                  alt={service.name}
                  fill
                  sizes="80px"
                  className="object-cover"
                />
              </div>
              <div className="min-w-0">
                <h3 className="line-clamp-2 font-medium text-foreground">
                  {service.name}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {service.duration} menit
                </p>
              </div>
            </div>
          </>
        }
      >
        <section className="rounded-2xl border border-border bg-card p-4 sm:p-6">
          <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold text-foreground">
            <Gift size={20} aria-hidden="true" /> Voucher
          </h2>
          <VoucherDeliveryFields
            idPrefix="checkout"
            sendTo={sendTo}
            deliveryMethod={deliveryMethod}
            defaultMessageOpen={Boolean(getValues("senderMessage").trim())}
            registerSendTo={() =>
              register("sendTo", {
                required: true,
                onChange: (event: { target: { value: string } }) =>
                  handleConditionalFieldsChange(
                    event.target.value as SendTo,
                    getValues("deliveryMethod")
                  ),
              })
            }
            recipientNameRegistration={register(
              "recipientName",
              recipientNameRules(sendTo)
            )}
            recipientNameError={errors.recipientName}
            senderMessageRegistration={register("senderMessage", senderMessageRules)}
            senderMessageError={errors.senderMessage}
            recipientPhoneRegistration={register(
              "recipientPhone",
              recipientPhoneRules(showRecipientPhone)
            )}
            recipientPhoneError={errors.recipientPhone}
            recipientEmailRegistration={register(
              "recipientEmail",
              recipientEmailRules(showRecipientEmail)
            )}
            recipientEmailError={errors.recipientEmail}
            showRecipientPhone={showRecipientPhone}
            showRecipientEmail={showRecipientEmail}
            onIncludeWhatsAppChange={(includeWhatsApp) => {
              const nextDeliveryMethod = includeWhatsApp
                ? DeliveryMethod.BOTH
                : DeliveryMethod.EMAIL;
              setValue("deliveryMethod", nextDeliveryMethod, {
                shouldValidate: true,
              });
              handleConditionalFieldsChange(
                getValues("sendTo"),
                nextDeliveryMethod
              );
            }}
          />
        </section>
        <CustomerFields
          idPrefix="checkout"
          nameRegistration={register("customerName", customerNameRules)}
          emailRegistration={register("customerEmail", customerEmailRules)}
          phoneRegistration={register("customerPhone", customerPhoneRules)}
          errors={{
            name: errors.customerName,
            email: errors.customerEmail,
            phone: errors.customerPhone,
          }}
        />
      </CheckoutFormLayout>
    </CheckoutShell>
  );
}
