import Link from "next/link";
import { formatJakartaDateTime } from "@/lib/catalog/promotions";
import type { CatalogService } from "@/lib/catalog/types";
import { formatCurrency } from "@/lib/constants";

interface EffectivePriceProps {
  service: Pick<CatalogService, "price" | "compare_at_price" | "promotion">;
  /** Base price typed in the form, to warn when it cancels the promotion. */
  draftBasePrice: number;
}

export function EffectivePrice({ service, draftBasePrice }: EffectivePriceProps) {
  const { price, promotion } = service;
  const dropsPromotion = Boolean(promotion) && draftBasePrice > 0 && draftBasePrice <= price;

  return (
    <div className="rounded-lg border border-border bg-muted/30 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-muted-foreground">Harga berlaku sekarang</span>
        <span className="flex items-baseline gap-2 tabular-nums">
          {service.compare_at_price ? (
            <s className="text-muted-foreground">{formatCurrency(service.compare_at_price)}</s>
          ) : null}
          <span className="text-base font-semibold text-foreground">{formatCurrency(price)}</span>
        </span>
      </div>
      <p className="mt-1 text-muted-foreground">
        {promotion ? (
          <>
            Promosi aktif: <span className="font-medium text-primary">{promotion.name}</span>, sampai{" "}
            {formatJakartaDateTime(promotion.ends_at)}.{" "}
          </>
        ) : (
          "Tidak ada promosi aktif. "
        )}
        <Link href="/admin/promotions" className="font-medium text-primary underline underline-offset-2">
          Kelola promosi
        </Link>
      </p>
      {dropsPromotion ? (
        <p className="mt-2 text-destructive">
          Harga jual normal ini tidak lebih tinggi dari harga promo, jadi promosi tidak berlaku lagi untuk layanan ini.
        </p>
      ) : null}
    </div>
  );
}
