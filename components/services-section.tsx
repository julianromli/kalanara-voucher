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
  displayServiceName,
  splitServiceDescription,
} from "@/lib/utils/serviceDisplay";
import type { ServicesCopy } from "@/lib/landingCopy";
import { getBundleCopy } from "@/lib/seasonalPromoCopy";

interface ServicesSectionProps {
  services: Service[];
  copy: ServicesCopy;
  /** Promo end time; when set, the bundle block and every card count down. */
  promoEndAt?: string | null;
}

function hasOwnPhoto(image: string) {
  return hasServiceImage(image) && image.trim() !== getDefaultServiceImageUrl();
}

const BUNDLE_CATEGORY = /bundle/i;

/** Bundles are the packages filed under the admin's "Bundle Package" category. */
export function isBundleService(service: Service): boolean {
  const category = service.category;
  if (!category) {
    return false;
  }
  return BUNDLE_CATEGORY.test(category.slug) || BUNDLE_CATEGORY.test(category.name);
}

interface Savings {
  amount: number;
  percent: number;
}

/** A bundle offered inside one envelope of the landing surprise. */
export interface SurpriseGift {
  service: Service;
  name: string;
  body: string;
  listPrice: number;
  savings: Savings;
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
    .flatMap(({ service, listPrice, body, savings }) =>
      listPrice && savings
        ? [{ service, name: giftName(service), body, listPrice, savings }]
        : []
    )
    .sort((a, b) => a.service.price - b.service.price)
    .slice(0, SURPRISE_GIFT_COUNT);
}

/** A service with its description parsed once: list price, body text, savings. */
interface PricedService {
  service: Service;
  listPrice: number | null;
  body: string;
  savings: Savings | null;
}

function priceService(service: Service): PricedService {
  const { listPrice, body } = splitServiceDescription(service.description, service.price);
  // What the buyer saves against the "Harga normal" line, if there is one.
  const savings = listPrice
    ? {
        amount: listPrice - service.price,
        percent: Math.round(((listPrice - service.price) / listPrice) * 100),
      }
    : null;
  return { service, listPrice, body, savings };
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
  const { service, listPrice, body, savings } = item;
  const name = displayServiceName(service.name, service.duration);
  const categoryName = service.category?.name?.trim();
  const detailHref = `/voucher/${service.id}`;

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
          {categoryName ? (
            <>
              <span className="min-w-0 truncate" title={categoryName}>
                {categoryName}
              </span>
              <span aria-hidden="true">·</span>
            </>
          ) : null}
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
          {promoEndAt ? (
            <PromoCountdown endAt={promoEndAt} variant="card" className="mb-3" />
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

function BundleItem({ item, promoEndAt }: ItemProps) {
  const { service, listPrice, body, savings } = item;
  const name = displayServiceName(service.name, service.duration);
  const detailHref = `/voucher/${service.id}`;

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
        <h3 className="mt-3 text-xl font-semibold leading-snug tracking-[-0.01em] text-balance break-words">
          {name}
        </h3>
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
          {promoEndAt ? (
            <PromoCountdown endAt={promoEndAt} variant="card" className="mb-3" />
          ) : null}
          <AddToCartButton service={service} layout="card" />
        </div>
      </div>
    </li>
  );
}
