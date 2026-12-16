"use client";

import type { Ref } from "react";
import { useState } from "react";
import { Turnstile, type TurnstileInstance } from "@marsidev/react-turnstile";

/** Must match TURNSTILE_CHECKOUT_ACTION in lib/turnstile.ts. */
const CHECKOUT_ACTION = "checkout";

export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || "";

interface CheckoutTurnstileProps {
  turnstileRef: Ref<TurnstileInstance | undefined>;
  onToken: (token: string | null) => void;
}

/**
 * Cloudflare Turnstile bot check for checkout. Usually invisible: it only
 * takes space when Cloudflare wants the visitor to click. The server
 * confirms the token before any order is created.
 */
export function CheckoutTurnstile({ turnstileRef, onToken }: CheckoutTurnstileProps) {
  const [failed, setFailed] = useState(false);

  if (!TURNSTILE_SITE_KEY) return null;

  return (
    <div>
      <Turnstile
        ref={turnstileRef}
        siteKey={TURNSTILE_SITE_KEY}
        options={{
          action: CHECKOUT_ACTION,
          appearance: "interaction-only",
          size: "flexible",
          theme: "light",
          language: "id",
        }}
        onSuccess={(token) => {
          setFailed(false);
          onToken(token);
        }}
        onExpire={() => onToken(null)}
        onError={() => {
          setFailed(true);
          onToken(null);
        }}
        onUnsupported={() => {
          setFailed(true);
          onToken(null);
        }}
      />
      {failed ? (
        <p className="text-sm text-destructive" role="alert">
          Verifikasi keamanan gagal dimuat. Matikan pemblokir iklan atau muat ulang halaman.
        </p>
      ) : null}
    </div>
  );
}
