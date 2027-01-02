import { Fragment } from "react";
import Link from "next/link";
import Image from "next/image";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { SiteContainer } from "@/components/site-container";
import { AddToCartButton } from "@/components/add-to-cart-button";
import { PromoCountdown } from "@/components/promo-countdown";
import { formatCurrency } from "@/lib/constants";
import type { Service } from "@/lib/types";
import {
  getDefaultServiceImageUrl,
  hasServiceImage,
} from "@/lib/utils/serviceImages";
import {
  describeService,
  displayServiceName,
  formatBundleLine,
  isBundleService,
  serviceCountdownEnd,
  type BundleLine,
  type Savings,
  type ServiceDisplay,
} from "@/lib/utils/serviceDisplay";
import type { ServicesCopy } from "@/lib/landingCopy";
import { getBundleCopy } from "@/lib/seasonalPromoCopy";
import { cn } from "@/lib/utils";

interface ServicesSectionProps {
  services: Service[];
  copy: ServicesCopy;
  /** Site-wide promo end time. A card with its own promotion counts down to that. */
  promoEndAt?: string | null;
}

function hasOwnPhoto(image: string) {
  return hasServiceImage(image) && image.trim() !== getDefaultServiceImageUrl();
}

/** A bundle offered inside one envelope of the landing surprise. */
export interface SurpriseGift {
  service: Service;
  name: string;
  body: string;
  listPrice: number;
  savings: Savings;
  promotionName?: string | null;
  sessionCount?: number | null;
  contents?: BundleLine[];
}

const SURPRISE_GIFT_COUNT = 3;

/** The envelope already says it is a promo, so drop those words from the name. */
function giftName(service: Service): string {
  return displayServiceName(service.name, service.duration)
    .replace(/^best deal\s+/i, "")
    .replace(/\s*-\s*flash sale\s*[\d.]*/i, "")
    .trim();
}

/** The easiest bundles to say yes to: real savings, lowest price first. */
export function pickSurpriseGifts(services: Service[]): SurpriseGift[] {
  return services
    .filter(isBundleService)
    .map(priceService)
    .flatMap(({ service, listPrice, body, savings, promotionName, sessionCount, contents }) =>
      listPrice && savings
        ? [{ service, name: giftName(service), body, listPrice, savings, promotionName, sessionCount, contents }]
        : []
    )
    .sort((a, b) => a.service.price - b.service.price)
    .slice(0, SURPRISE_GIFT_COUNT);
}

interface PricedService extends ServiceDisplay {
  service: Service;
}

function priceService(service: Service): PricedService {
  return { service, ...describeService(service) };
}

export function ServicesSection({ services, copy, promoEndAt }: ServicesSectionProps) {
  const priced = services.map(priceService);
  const bundles = priced
    .filter((item) => isBundleService(item.service))
    .sort((a, b) => (b.savings?.amount ?? 0) - (a.savings?.amount ?? 0));
  const singles = priced.filter((item) => !isBundleService(item.service));
  const bundleCopy = getBundleCopy(promoEndAt);

  return (
    <section
      id="services"
      aria-labelledby="services-title"
      className="scroll-mt-36 bg-background py-20 md:py-28"
    >
      <SiteContainer>
        {bundles.length > 0 ? (
          <div
            aria-labelledby="bundles-title"
            className="mb-20 rounded-2xl bg-primary px-5 py-10 text-primary-foreground sm:px-8 md:mb-28 md:px-10 md:py-14"
            role="region"
          >
            <div className="mb-8 flex flex-col gap-6 md:mb-10 lg:flex-row lg:items-end lg:justify-between">
              <div className="flex max-w-prose flex-col">
                <p className="text-sm font-medium uppercase tracking-[0.12em] text-primary-foreground/75">
                  {bundleCopy.eyebrow}
                </p>
                <h2
                  id="bundles-title"
                  className="t-title mt-2 text-3xl sm:text-4xl"
                >
                  {bundleCopy.title}
                </h2>
                <p className="t-lede mt-3 text-base text-primary-foreground/80">
                  {bundleCopy.description}
                </p>
              </div>
              {promoEndAt ? (
                <PromoCountdown endAt={promoEndAt} variant="panel" className="shrink-0" />
              ) : null}
            </div>
            <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              {bundles.map((item) => (
                <BundleItem key={item.service.id} item={item} promoEndAt={promoEndAt} />
              ))}
            </ul>
          </div>
        ) : null}

        <div className="mb-10 flex max-w-prose flex-col md:mb-14">
          <h2
            id="services-title"
            className="t-title text-3xl text-foreground sm:text-4xl"
          >
            {copy.title}
          </h2>
          <p className="t-lede mt-4 text-base text-foreground/70">
            {copy.description}
          </p>
        </div>

        {singles.length > 0 ? (
          <ul className="grid grid-cols-1 gap-x-6 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
            {singles.map((item) => (
              <ServiceItem key={item.service.id} item={item} promoEndAt={promoEndAt} />
            ))}
          </ul>
        ) : bundles.length > 0 ? null : (
          <p className="rounded-xl bg-muted px-6 py-12 text-center text-foreground/70">
            {copy.emptyState}
          </p>
        )}
      </SiteContainer>
    </section>
  );
}

interface ItemProps {
  item: PricedService;
  promoEndAt?: string | null;
}

function ServiceItem({ item, promoEndAt }: ItemProps) {
  const { service, listPrice, body, savings, meta, promotionName } = item;
  const name = displayServiceName(service.name, service.duration);
  const detailHref = `/voucher/${service.id}`;
  const countdownEnd = serviceCountdownEnd(service, promoEndAt);

  return (
    <li className="flex flex-col">
      <Link
        href={detailHref}
        tabIndex={-1}
        aria-hidden="true"
        className="img-hover-zoom relative block aspect-[4/3] w-full overflow-hidden rounded-lg bg-muted"
      >
        {hasOwnPhoto(service.image) ? (
          <Image
            src={service.image}
            alt={service.name}
            fill
            sizes="(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 33vw"
            className="object-cover"
          />
        ) : (
          <span
            data-testid="service-photo-fallback"
            className="flex h-full w-full items-center justify-center bg-primary"
          >
            <Image
              src="/logo-kalanara-light.png"
              alt=""
              width={128}
              height={33}
              className="h-auto w-28 opacity-90"
            />
          </span>
        )}
        {savings ? <SavingsBadge savings={savings} /> : null}
      </Link>

      <div className="flex flex-1 flex-col pt-4">
        <p className="flex flex-wrap items-center gap-x-2 text-sm text-foreground/65">
          {meta.map((label) => (
            <Fragment key={label}>
              <span className="min-w-0 truncate" title={label}>
                {label}
              </span>
              <span aria-hidden="true">·</span>
            </Fragment>
          ))}
          <span className="whitespace-nowrap tabular-nums">
            {service.duration} menit
          </span>
        </p>
        <h3 className="mt-1.5 text-xl font-semibold leading-snug tracking-[-0.01em] text-foreground text-balance break-words">
          {name}
        </h3>
        {body ? (
          <p className="mt-2 line-clamp-2 text-sm leading-[1.55] text-foreground/70 text-pretty break-words">
            {body}
          </p>
        ) : null}

        <div className="mt-auto pt-5">
          {promotionName ? <PromotionLabel name={promotionName} className="mb-2" /> : null}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p className="flex min-w-0 items-baseline gap-2">
              <span className="text-lg font-medium tabular-nums text-foreground">
                {formatCurrency(service.price)}
              </span>
              {listPrice ? (
                <s className="text-sm tabular-nums text-foreground/55">
                  <span className="sr-only">Harga normal </span>
                  {formatCurrency(listPrice)}
                </s>
              ) : null}
              {savings ? (
                <span className="sr-only">
                  , hemat {formatCurrency(savings.amount)}
                </span>
              ) : null}
            </p>
            <Link
              href={detailHref}
              className="inline-flex min-h-11 shrink-0 items-center gap-1 text-sm font-medium text-foreground/70 transition-colors duration-150 hover:text-foreground"
            >
              Lihat detail
              <span className="sr-only"> {name}</span>
              <HugeiconsIcon icon={ArrowRight01Icon} size={16} aria-hidden />
            </Link>
          </div>
          {countdownEnd ? (
            <PromoCountdown endAt={countdownEnd} variant="card" className="mb-3" />
          ) : null}
          <AddToCartButton service={service} layout="card" />
        </div>
      </div>
    </li>
  );
}

function SavingsBadge({ savings }: { savings: Savings }) {
  return (
    <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-primary px-3 py-1 text-xs font-semibold tabular-nums text-primary-foreground shadow-sm">
      Hemat {formatCurrency(savings.amount)}
      <span className="font-medium text-primary-foreground/75">
        {savings.percent}%
      </span>
    </span>
  );
}

function PromotionLabel({ name, className }: { name: string; className?: string }) {
  return (
    <p
      className={cn(
        "w-fit max-w-full rounded-md border border-primary/30 px-2 py-0.5 text-xs font-semibold text-primary break-words",
        className
      )}
    >
      {name}
    </p>
  );
}

function BundleItem({ item, promoEndAt }: ItemProps) {
  const { service, listPrice, body, savings, promotionName, sessionCount, contents } = item;
  const name = displayServiceName(service.name, service.duration);
  const detailHref = `/voucher/${service.id}`;
  const countdownEnd = serviceCountdownEnd(service, promoEndAt);
  const location = service.location?.trim();

  return (
    <li className="flex flex-col overflow-hidden rounded-xl bg-background text-foreground">
      {hasOwnPhoto(service.image) ? (
        <Link
          href={detailHref}
          tabIndex={-1}
          aria-hidden="true"
          className="img-hover-zoom relative block aspect-[16/9] w-full overflow-hidden bg-muted"
        >
          <Image
            src={service.image}
            alt={service.name}
            fill
            sizes="(max-width: 639px) 100vw, 50vw"
            className="object-cover"
          />
        </Link>
      ) : null}

      <div className="flex flex-1 flex-col p-5 sm:p-6">
        {savings || promotionName ? (
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {savings ? (
              <p className="inline-flex w-fit items-baseline gap-2 rounded-lg bg-primary/10 px-3 py-1.5 text-primary">
                <span className="text-base font-semibold tabular-nums">
                  Hemat {formatCurrency(savings.amount)}
                </span>
                <span className="text-sm font-medium tabular-nums">
                  ({savings.percent}%)
                </span>
              </p>
            ) : null}
            {promotionName ? <PromotionLabel name={promotionName} /> : null}
          </div>
        ) : null}
        <h3 className="text-xl font-semibold leading-snug tracking-[-0.01em] text-balance break-words">
          {name}
        </h3>
        {sessionCount || location ? (
          <p className="mt-1.5 text-sm font-medium text-foreground/70">
            {[sessionCount ? `${sessionCount} sesi` : null, location].filter(Boolean).join(" · ")}
          </p>
        ) : null}
        {contents.length > 0 ? (
          <ul aria-label={`Isi paket ${name}`} className="mt-3 space-y-1.5 text-sm">
            {contents.map((line) => (
              <li key={`${line.name}-${line.duration}`} className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 break-words">{formatBundleLine(line)}</span>
                {line.duration ? (
                  <span className="shrink-0 tabular-nums text-foreground/60">{line.duration} menit</span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        {body ? (
          <p className="mt-2 line-clamp-3 text-sm leading-[1.55] text-foreground/70 text-pretty break-words">
            {body}
          </p>
        ) : null}

        <div className="mt-auto pt-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p className="flex min-w-0 items-baseline gap-2">
              <span className="text-2xl font-semibold tabular-nums">
                {formatCurrency(service.price)}
              </span>
              {listPrice ? (
                <s className="text-sm tabular-nums text-foreground/55">
                  <span className="sr-only">Harga normal </span>
                  {formatCurrency(listPrice)}
                </s>
              ) : null}
            </p>
            <Link
              href={detailHref}
              className="inline-flex min-h-11 shrink-0 items-center gap-1 text-sm font-medium text-foreground/70 transition-colors duration-150 hover:text-foreground"
            >
              Lihat detail
              <span className="sr-only"> {name}</span>
              <HugeiconsIcon icon={ArrowRight01Icon} size={16} aria-hidden />
            </Link>
          </div>
          {countdownEnd ? (
            <PromoCountdown endAt={countdownEnd} variant="card" className="mb-3" />
          ) : null}
          <AddToCartButton service={service} layout="card" />
        </div>
      </div>
    </li>
  );
}
