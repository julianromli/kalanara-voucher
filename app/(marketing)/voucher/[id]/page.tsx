import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { Clock, ChevronLeft, Gift, Calendar, Layers } from "lucide-react";
import { CartPriceSync } from "@/app/(public)/(marketing)/cart-price-sync";
import { formatCurrency, APP_CONFIG } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { AddToCartButton } from "@/components/add-to-cart-button";
import { TrackViewContent } from "@/components/track-view-content";
import { getPublicServiceById, toService } from "@/lib/publicServices";
import type { Service } from "@/lib/types";
import {
  describeService,
  formatBundleLine,
  serviceCountdownEnd,
} from "@/lib/utils/serviceDisplay";
import { PromoCountdown } from "@/components/promo-countdown";
import { getPromoCountdownEndAt } from "@/lib/promoCountdown";

interface PageProps {
  params: Promise<{ id: string }>;
}

async function getVoucherService(id: string): Promise<Service | null> {
  const row = await getPublicServiceById(id);
  return row ? toService(row) : null;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const service = await getVoucherService(id);

  if (!service) {
    return {
      title: "Paket Tidak Ditemukan | Kalanara Spa",
    };
  }

  const display = describeService(service);
  const body = display.body || display.contents.map(formatBundleLine).join(" · ");

  return {
    title: `${service.name} | Voucher Kalanara Spa`,
    description: body,
    openGraph: {
      title: `${service.name} | Voucher Kalanara Spa`,
      description: body,
      images: service.image ? [service.image] : undefined,
    },
  };
}

export default async function VoucherDetailPage({ params }: PageProps) {
  const { id } = await params;
  const [service, promoEndAt] = await Promise.all([
    getVoucherService(id),
    getPromoCountdownEndAt(),
  ]);

  if (!service) {
    notFound();
  }

  const {
    listPrice,
    savings,
    body: description,
    promotionName,
    meta,
    sessionCount,
    contents,
  } = describeService(service);
  const countdownEnd = serviceCountdownEnd(service, promoEndAt);

  return (
    <div className="min-h-screen bg-background">
      <CartPriceSync services={[service]} />
      <TrackViewContent
        id={service.id}
        name={service.name}
        price={service.price}
      />
      <div className="max-w-7xl mx-auto px-4 pt-8">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors duration-150 group"
        >
          <ChevronLeft
            size={20}
            className="transition-transform duration-150 ease-out group-hover:-translate-x-1 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0"
          />
          <span>Kembali</span>
        </Link>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-12">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12">
          <div className="relative rounded-2xl overflow-hidden shadow-spa-lg h-[400px] lg:h-[500px]">
            <Image
              src={
                service.image ||
                "https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=800&q=80"
              }
              alt={service.name}
              fill
              sizes="(max-width: 768px) 100vw, 50vw"
              preload
              className="object-cover"
            />
            <div className="absolute top-4 right-4 bg-card/90 backdrop-blur px-4 py-2 rounded-full flex items-center gap-2 shadow-sm">
              <Clock size={16} className="text-muted-foreground" />
              <span className="font-medium text-foreground">
                {service.duration} menit
              </span>
            </div>
          </div>

          <div className="flex flex-col">
            <span className="text-muted-foreground uppercase tracking-wider text-sm mb-2">
              {meta.join(" · ")}
            </span>
            <h1 className="font-sans font-semibold text-3xl sm:text-4xl lg:text-5xl text-foreground mb-6 text-balance break-words">
              {service.name}
            </h1>
            {description ? (
              <p className="text-muted-foreground text-lg leading-relaxed mb-8 text-pretty">
                {description}
              </p>
            ) : null}

            {contents.length > 0 ? (
              <section aria-labelledby="bundle-contents-title" className="mb-8 rounded-xl border border-border bg-card p-5">
                <h2 id="bundle-contents-title" className="text-lg font-semibold text-foreground">
                  Isi paket
                </h2>
                <ul className="mt-3 divide-y divide-border">
                  {contents.map((line) => (
                    <li key={`${line.name}-${line.duration}`} className="py-3 first:pt-0 last:pb-0">
                      <p className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 font-medium text-foreground break-words">
                          {formatBundleLine(line)}
                        </span>
                        {line.duration ? (
                          <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
                            {line.duration} menit
                          </span>
                        ) : null}
                      </p>
                      {line.detail ? (
                        <p className="mt-1 text-sm text-muted-foreground text-pretty">{line.detail}</p>
                      ) : null}
                    </li>
                  ))}
                </ul>
                <p className="mt-4 text-sm text-muted-foreground">
                  Satu kode voucher. Setiap sesi bisa ditukar satu per satu.
                </p>
              </section>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 mb-8">
              <div className="bg-card p-4 rounded-xl border border-border card-hover-lift">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-muted rounded-full flex items-center justify-center">
                    {sessionCount ? (
                      <Layers size={20} className="text-muted-foreground" />
                    ) : (
                      <Clock size={20} className="text-muted-foreground" />
                    )}
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">{sessionCount ? "Jumlah Sesi" : "Durasi"}</p>
                    <p className="font-semibold text-foreground">
                      {sessionCount ? `${sessionCount} sesi` : `${service.duration} menit`}
                    </p>
                  </div>
                </div>
              </div>
              <div className="bg-card p-4 rounded-xl border border-border card-hover-lift">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-muted rounded-full flex items-center justify-center">
                    <Calendar size={20} className="text-muted-foreground" />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Masa Berlaku</p>
                    <p className="font-semibold text-foreground">
                      {APP_CONFIG.voucherValidityMonths} bulan
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {countdownEnd ? (
              <PromoCountdown endAt={countdownEnd} variant="notice" className="mb-4" />
            ) : null}
            <div className="mt-auto bg-card p-5 sm:p-6 rounded-2xl border border-border shadow-spa">
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                <div>
                  {promotionName ? (
                    <p className="mb-3 w-fit max-w-full rounded-md border border-primary/30 px-2 py-0.5 text-xs font-semibold text-primary break-words">
                      {promotionName}
                    </p>
                  ) : null}
                  <p className="text-sm text-muted-foreground mb-1">
                    Harga Voucher
                  </p>
                  <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="font-sans font-semibold text-3xl tabular-nums text-foreground">
                      {formatCurrency(service.price)}
                    </span>
                    {listPrice ? (
                      <s className="text-base tabular-nums text-muted-foreground">
                        <span className="sr-only">Harga normal </span>
                        {formatCurrency(listPrice)}
                      </s>
                    ) : null}
                  </p>
                </div>
                {savings ? (
                  <p className="rounded-lg bg-primary/10 px-3 py-1.5 text-sm font-semibold tabular-nums text-primary">
                    Hemat {formatCurrency(savings.amount)} ({savings.percent}%)
                  </p>
                ) : null}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <AddToCartButton service={service} layout="featured" />

                <Button
                  asChild
                  variant="outline"
                  className="h-auto min-h-11 w-full gap-2 whitespace-normal px-4 py-3 text-base font-medium leading-none has-[>svg]:px-4"
                >
                  <Link href={`/checkout/${service.id}`}>
                    <Gift size={20} className="shrink-0" />
                    Beli 1 Voucher Sekarang
                  </Link>
                </Button>
              </div>

              <p className="text-center text-muted-foreground text-sm mt-4">
                Langsung dikirim via Email dan WhatsApp
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
