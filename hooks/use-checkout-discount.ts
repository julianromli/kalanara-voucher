"use client";

import { useState } from "react";
import type {
  CheckoutDiscountSummary,
  DiscountCodePreviewResponse,
} from "@/lib/scalev/types";
import { normalizePhoneInput } from "@/lib/checkout/client";

type Toast = (message: string, type: "success" | "error") => void;

interface UseCheckoutDiscountOptions {
  customerEmail: string;
  customerPhone: string;
  serviceIds: string[];
  showToast: Toast;
}

/** The buyer and items a discount preview was asked for. */
interface DiscountInputs {
  email: string;
  phone: string;
  key: string;
}

interface DiscountOutcome extends DiscountInputs {
  pricing: CheckoutDiscountSummary | null;
  error: string | null;
}

function sameInputs(a: DiscountInputs, b: DiscountInputs) {
  return a.email === b.email && a.phone === b.phone && a.key === b.key;
}

export function useCheckoutDiscount({
  customerEmail,
  customerPhone,
  serviceIds,
  showToast,
}: UseCheckoutDiscountOptions) {
  const [codeInput, setCodeInputState] = useState("");
  const [outcome, setOutcome] = useState<DiscountOutcome | null>(null);
  const [isApplying, setIsApplying] = useState(false);

  const currentInputs: DiscountInputs = {
    email: customerEmail.trim(),
    phone: normalizePhoneInput(customerPhone),
    key: serviceIds.join(","),
  };
  // A preview only counts for the buyer and items it was checked against: if
  // the email, phone or cart changed since (or changed while the request was
  // in flight), the result is dropped instead of being applied to new inputs.
  const currentOutcome =
    outcome && sameInputs(outcome, currentInputs) ? outcome : null;
  const appliedDiscount = currentOutcome?.pricing ?? null;
  const error = currentOutcome?.error ?? null;

  const setCodeInput = (value: string) => {
    setCodeInputState(value.toUpperCase());
    setOutcome((current) => (current?.error ? null : current));
  };

  const applyDiscount = async () => {
    if (!codeInput.trim()) {
      showToast("Masukkan kode diskon terlebih dahulu.", "error");
      return;
    }
    if (!customerEmail.trim() || !customerPhone.trim()) {
      showToast(
        "Isi email dan WhatsApp pembeli dulu sebelum pakai kode diskon.",
        "error"
      );
      return;
    }

    const requestInputs = currentInputs;
    setIsApplying(true);
    setOutcome(null);
    try {
      const response = await fetch("/api/discount-codes/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerEmail: requestInputs.email,
          customerPhone: requestInputs.phone,
          discountCode: codeInput,
          serviceIds,
        }),
      });
      const result = (await response.json()) as DiscountCodePreviewResponse;
      if (!response.ok || !result.success || !result.pricing) {
        throw new Error(result.error || "Kode diskon belum bisa dipakai.");
      }
      setOutcome({ ...requestInputs, pricing: result.pricing, error: null });
      setCodeInputState(result.pricing.code);
      showToast("Kode diskon berhasil diterapkan.", "success");
    } catch (caughtError) {
      const message =
        caughtError instanceof Error
          ? caughtError.message
          : "Kode diskon belum bisa dipakai.";
      setOutcome({ ...requestInputs, pricing: null, error: message });
      showToast(message, "error");
    } finally {
      setIsApplying(false);
    }
  };

  const removeDiscount = () => {
    setOutcome(null);
    setCodeInputState("");
  };

  return {
    codeInput,
    setCodeInput,
    appliedDiscount,
    error,
    isApplying,
    applyDiscount,
    removeDiscount,
  };
}
