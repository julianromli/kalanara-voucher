"use client";

import { useState } from "react";
import type { FieldError, UseFormRegisterReturn } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getDeliveryPreview } from "@/lib/checkout/client";
import { DeliveryMethod, SendTo } from "@/lib/types";

interface VoucherDeliveryFieldsProps {
  idPrefix: string;
  sendTo: SendTo;
  deliveryMethod: DeliveryMethod;
  /** Opens the message field on mount, e.g. when a message was already typed. */
  defaultMessageOpen?: boolean;
  registerSendTo: () => UseFormRegisterReturn;
  recipientNameRegistration: UseFormRegisterReturn;
  recipientNameError?: FieldError;
  senderMessageRegistration: UseFormRegisterReturn;
  senderMessageError?: FieldError;
  recipientPhoneRegistration: UseFormRegisterReturn;
  recipientPhoneError?: FieldError;
  recipientEmailRegistration: UseFormRegisterReturn;
  recipientEmailError?: FieldError;
  showRecipientPhone: boolean;
  showRecipientEmail: boolean;
  onIncludeWhatsAppChange: (includeWhatsApp: boolean) => void;
}

function FieldErrorMessage({ id, error }: { id: string; error?: FieldError }) {
  return error ? (
    <p id={id} className="mt-1 text-xs text-destructive" role="alert">
      {error.message}
    </p>
  ) : null;
}

export function VoucherDeliveryFields({
  idPrefix,
  sendTo,
  deliveryMethod,
  defaultMessageOpen = false,
  registerSendTo,
  recipientNameRegistration,
  recipientNameError,
  senderMessageRegistration,
  senderMessageError,
  recipientPhoneRegistration,
  recipientPhoneError,
  recipientEmailRegistration,
  recipientEmailError,
  showRecipientPhone,
  showRecipientEmail,
  onIncludeWhatsAppChange,
}: VoucherDeliveryFieldsProps) {
  const [messageToggledOpen, setMessageOpen] = useState(defaultMessageOpen);
  // A hidden error would block submission without explanation.
  const messageOpen = messageToggledOpen || Boolean(senderMessageError);
  const forSelf = sendTo === SendTo.PURCHASER;
  const includeWhatsApp =
    deliveryMethod === DeliveryMethod.WHATSAPP ||
    deliveryMethod === DeliveryMethod.BOTH;
  const recipientNameId = `${idPrefix}-recipient-name`;
  const recipientNameHelpId = `${recipientNameId}-help`;
  const recipientNameErrorId = `${recipientNameId}-error`;
  const senderMessageId = `${idPrefix}-sender-message`;
  const senderMessageErrorId = `${senderMessageId}-error`;
  const recipientPhoneId = `${idPrefix}-recipient-phone`;
  const recipientPhoneErrorId = `${recipientPhoneId}-error`;
  const recipientEmailId = `${idPrefix}-recipient-email`;
  const recipientEmailErrorId = `${recipientEmailId}-error`;
  const sendToLabelId = `${idPrefix}-send-to-label`;
  const includeWhatsAppId = `${idPrefix}-include-whatsapp`;

  return (
    <div className="grid gap-4">
      <div>
        <p
          id={sendToLabelId}
          className="mb-2 text-sm font-medium text-muted-foreground"
        >
          Voucher ini untuk siapa?
        </p>
        <div
          role="radiogroup"
          aria-labelledby={sendToLabelId}
          className="grid grid-cols-2 gap-3"
        >
          {[
            { value: SendTo.PURCHASER, label: "Untuk saya" },
            { value: SendTo.RECIPIENT, label: "Untuk orang lain" },
          ].map((option) => {
            const radioId = `${idPrefix}-send-to-${option.value}`;
            return (
              <label
                key={option.value}
                htmlFor={radioId}
                className="choice-option focus-within:outline-none text-sm leading-tight sm:text-base"
              >
                <input
                  id={radioId}
                  type="radio"
                  value={option.value}
                  {...registerSendTo()}
                  className="sr-only"
                />
                <span className="choice-option-dot" aria-hidden="true" />
                <span className="font-medium text-foreground">{option.label}</span>
              </label>
            );
          })}
        </div>
      </div>

      <div>
        <label
          htmlFor={recipientNameId}
          className="mb-2 block text-sm font-medium text-muted-foreground"
        >
          {forSelf ? "Nama di voucher" : "Nama penerima"}
        </label>
        <Input
          id={recipientNameId}
          {...recipientNameRegistration}
          placeholder="Nama penerima voucher"
          className={recipientNameError ? "border-destructive" : ""}
          aria-invalid={Boolean(recipientNameError)}
          aria-describedby={
            recipientNameError
              ? `${recipientNameHelpId} ${recipientNameErrorId}`
              : recipientNameHelpId
          }
        />
        <p id={recipientNameHelpId} className="mt-1 text-xs text-muted-foreground">
          {forSelf
            ? "Kosongkan jika sama dengan nama kamu."
            : "Nama ini akan tercetak di voucher."}
        </p>
        <FieldErrorMessage id={recipientNameErrorId} error={recipientNameError} />
      </div>

      <div>
        <Button
          type="button"
          className="min-h-11"
          aria-expanded={messageOpen}
          aria-controls={messageOpen ? senderMessageId : undefined}
          onClick={() => setMessageOpen((open) => !open)}
        >
          {messageOpen ? "Tutup ucapan" : "Tambah ucapan"}
        </Button>
        {messageOpen ? (
          <div className="mt-2">
            <label
              htmlFor={senderMessageId}
              className="mb-2 block text-sm font-medium text-muted-foreground"
            >
              Pesan untuk penerima
            </label>
            <textarea
              id={senderMessageId}
              {...senderMessageRegistration}
              rows={2}
              placeholder="Tulis pesan singkat jika mau"
              aria-invalid={Boolean(senderMessageError)}
              aria-describedby={senderMessageError ? senderMessageErrorId : undefined}
              className="min-h-20 w-full resize-none rounded-lg border border-border bg-background px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <FieldErrorMessage id={senderMessageErrorId} error={senderMessageError} />
          </div>
        ) : null}
      </div>

      <label
        htmlFor={includeWhatsAppId}
        className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-border px-4 text-sm text-foreground"
      >
        <input
          id={includeWhatsAppId}
          type="checkbox"
          checked={includeWhatsApp}
          onChange={(event) => onIncludeWhatsAppChange(event.target.checked)}
        />
        Siapkan juga pesan WhatsApp
      </label>

      <p className="text-sm text-foreground">{getDeliveryPreview(sendTo, deliveryMethod)}</p>

      {showRecipientPhone ? (
        <div>
          <label
            htmlFor={recipientPhoneId}
            className="mb-2 block text-sm font-medium text-muted-foreground"
          >
            WhatsApp penerima
          </label>
          <Input
            id={recipientPhoneId}
            {...recipientPhoneRegistration}
            placeholder="+62 812 3456 7890"
            className={recipientPhoneError ? "border-destructive" : ""}
            aria-invalid={Boolean(recipientPhoneError)}
            aria-describedby={
              recipientPhoneError ? recipientPhoneErrorId : undefined
            }
          />
          <FieldErrorMessage id={recipientPhoneErrorId} error={recipientPhoneError} />
        </div>
      ) : null}

      {showRecipientEmail ? (
        <div>
          <label
            htmlFor={recipientEmailId}
            className="mb-2 block text-sm font-medium text-muted-foreground"
          >
            Email penerima
          </label>
          <Input
            id={recipientEmailId}
            {...recipientEmailRegistration}
            type="email"
            placeholder="penerima@email.com"
            className={recipientEmailError ? "border-destructive" : ""}
            aria-invalid={Boolean(recipientEmailError)}
            aria-describedby={
              recipientEmailError ? recipientEmailErrorId : undefined
            }
          />
          <FieldErrorMessage id={recipientEmailErrorId} error={recipientEmailError} />
        </div>
      ) : null}
    </div>
  );
}
