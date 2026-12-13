"use client";

import Link from "next/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { ShoppingBag01Icon } from "@hugeicons/core-free-icons";
import { useCartHydrated, useCartStore } from "@/store/cart-store";
import { cn } from "@/lib/utils";

interface CartNavLinkProps {
  className?: string;
}

export function CartNavLink({ className }: CartNavLinkProps) {
  // The saved cart loads after mount; until then render the empty state the
  // server rendered, so hydration matches.
  const hydrated = useCartHydrated();
  const storedCount = useCartStore((state) => state.items.length);
  const itemCount = hydrated ? storedCount : 0;

  return (
    <Link
      href="/checkout/cart"
      className={cn(
        "inline-flex min-h-11 items-center gap-1.5 px-1",
        className,
      )}
      aria-label={`Keranjang belanja, ${itemCount} voucher`}
    >
      <span className="relative inline-flex shrink-0">
        <HugeiconsIcon
          icon={ShoppingBag01Icon}
          size={16}
          className="shrink-0"
          aria-hidden
        />
        {itemCount > 0 ? (
          <span
            className={cn(
              "absolute -right-1 -top-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full px-0.5 text-[9px] font-semibold leading-none",
              "bg-destructive text-destructive-foreground ring-2 ring-background",
            )}
          >
            {itemCount > 99 ? "99+" : itemCount}
          </span>
        ) : null}
      </span>
      <span>Keranjang</span>
    </Link>
  );
}
