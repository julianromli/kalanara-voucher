"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/context/ToastContext";
import { useCopied } from "@/hooks/use-copied";
import { displayUrl } from "@/lib/membership/format";
import { cn } from "@/lib/utils";

interface CopyCardLinkButtonProps {
  cardUrl: string;
}

/** The card link plus a copy button; shows the full link if copying fails. */
export function CopyCardLinkButton({ cardUrl }: CopyCardLinkButtonProps) {
  const { showToast } = useToast();
  const { copied, copy } = useCopied();
  const [copyFailed, setCopyFailed] = useState(false);

  return (
    <>
      <p className={cn("mt-2 text-xs", copyFailed ? "break-all text-left select-all" : "truncate")}>
        {copyFailed ? cardUrl : displayUrl(cardUrl)}
      </p>
      <Button
        type="button"
        variant="outline"
        className="mt-2 h-11 w-full text-base"
        onClick={async () => {
          const ok = await copy(cardUrl);
          setCopyFailed(!ok);
          if (!ok) showToast("Link gagal disalin", "error");
        }}
      >
        {copied ? (
          <>
            <Check className="size-4" aria-hidden="true" />
            Tersalin
          </>
        ) : (
          "Salin link"
        )}
      </Button>
    </>
  );
}
