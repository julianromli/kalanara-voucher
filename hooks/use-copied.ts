"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Copies text to the clipboard and keeps `copied` true for `resetMs`.
 * `copy` resolves false when the clipboard is missing or refuses, so the
 * caller can offer a manual fallback.
 */
export function useCopied(resetMs = 1500): {
  copied: boolean;
  copy: (text: string) => Promise<boolean>;
} {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timeout = window.setTimeout(() => setCopied(false), resetMs);
    return () => window.clearTimeout(timeout);
  }, [copied, resetMs]);

  const copy = useCallback(async (text: string) => {
    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) return false;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      return true;
    } catch {
      setCopied(false);
      return false;
    }
  }, []);

  return { copied, copy };
}
