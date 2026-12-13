"use client";

import { useMemo, useRef, useState } from "react";
import { preferredPaymentMethod, sortPaymentOptions } from "@/lib/scalev/payment-order";
import type {
  ScalevCheckoutConfig,
  ScalevPaymentMethod,
  ScalevVABankCode,
} from "@/lib/scalev/types";

const PAYMENT_OPTIONS_ERROR = "Gagal memuat metode pembayaran.";
const PAYMENT_OPTIONS_RETRY_ERROR =
  "Gagal memuat metode pembayaran. Coba muat ulang.";
const PAYMENT_OPTIONS_UNAVAILABLE =
  "Metode pembayaran sedang tidak tersedia.";

export function usePaymentOptions(initialPaymentConfig: ScalevCheckoutConfig) {
  const retryInFlightRef = useRef(false);
  const initialPaymentMethod = preferredPaymentMethod(
    initialPaymentConfig.paymentOptions
  );
  const [paymentConfig, setPaymentConfig] =
    useState<ScalevCheckoutConfig>(initialPaymentConfig);
  const [paymentError, setPaymentError] = useState<string | null>(
    initialPaymentMethod ? null : PAYMENT_OPTIONS_UNAVAILABLE
  );
  const [isPaymentConfigLoading, setIsPaymentConfigLoading] = useState(false);
  const [paymentMethod, setPaymentMethod] =
    useState<ScalevPaymentMethod | null>(initialPaymentMethod);
  // The bank the buyer picked. The bank actually used is derived below, so a
  // pick that is not offered (or no pick yet) falls back to the first bank.
  const [pickedSubPaymentMethod, setSubPaymentMethod] =
    useState<ScalevVABankCode | "">("");

  const paymentOptions = useMemo(
    () => sortPaymentOptions(paymentConfig.paymentOptions),
    [paymentConfig]
  );
  const selectedPaymentOption = useMemo(
    () => paymentOptions.find((option) => option.code === paymentMethod) ?? null,
    [paymentMethod, paymentOptions]
  );
  const subMethods = selectedPaymentOption?.subMethods ?? [];
  const subPaymentMethod: ScalevVABankCode | "" =
    paymentMethod === "va"
      ? pickedSubPaymentMethod && subMethods.includes(pickedSubPaymentMethod)
        ? pickedSubPaymentMethod
        : (subMethods[0] ?? "")
      : "";

  const retryPaymentOptions = async () => {
    if (retryInFlightRef.current) {
      return;
    }

    retryInFlightRef.current = true;
    setIsPaymentConfigLoading(true);
    setPaymentError(null);

    try {
      const response = await fetch("/api/scalev/payment-options", {
        cache: "no-store",
      });
      if (!response.ok) {
        throw new Error(PAYMENT_OPTIONS_ERROR);
      }

      const result = (await response.json()) as {
        success: boolean;
        config?: ScalevCheckoutConfig;
      };

      if (!result.success || !result.config) {
        throw new Error(PAYMENT_OPTIONS_ERROR);
      }

      const nextMethod = preferredPaymentMethod(result.config.paymentOptions);
      setPaymentConfig(result.config);
      setPaymentMethod((current) =>
        current &&
        result.config?.paymentOptions.some((option) => option.code === current)
          ? current
          : nextMethod
      );

      if (!nextMethod) {
        setPaymentError(PAYMENT_OPTIONS_UNAVAILABLE);
      }
    } catch (error) {
      console.error("Failed to load Scalev payment options:", error);
      setPaymentError(PAYMENT_OPTIONS_RETRY_ERROR);
    } finally {
      retryInFlightRef.current = false;
      setIsPaymentConfigLoading(false);
    }
  };

  return {
    paymentConfig,
    paymentError,
    paymentMethod,
    setPaymentMethod,
    subPaymentMethod,
    setSubPaymentMethod,
    paymentOptions,
    selectedPaymentOption,
    isPaymentConfigLoading,
    retryPaymentOptions,
  };
}
