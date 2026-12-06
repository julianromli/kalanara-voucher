import Link from "next/link";
import Image from "next/image";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { SiteContainer } from "@/components/site-container";
import { AddToCartButton } from "@/components/add-to-cart-button";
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

interface ServicesSectionProps {
  services: Service[];
  copy: ServicesCopy;
}

function hasOwnPhoto(image: string) {
  return hasServiceImage(image) && image.trim() !== getDefaultServiceImageUrl();
}

export function ServicesSection({ services, copy }: ServicesSectionProps) {
  return (
    <section
      id="services"
      aria-labelledby="services-title"
      className="scroll-mt-36 bg-background py-20 md:py-28"
    >
      <SiteContainer>
        <div className="mb-10 flex max-w-2xl flex-col gap-3 md:mb-14">
          <h2
            id="services-title"
            className="font-serif text-3xl font-medium leading-tight text-foreground text-balance sm:text-4xl"
          >
            {copy.title}
          </h2>
          <p className="text-base leading-relaxed text-foreground/70 text-pretty">
            {copy.description}
          </p>
        </div>

        {services.length > 0 ? (
          <ul className="grid grid-cols-1 gap-x-6 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
            {services.map((service) => (
              <ServiceItem key={service.id} service={service} />
            ))}
          </ul>
        ) : (
          <p className="rounded-xl bg-muted px-6 py-12 text-center text-foreground/70">
            {copy.emptyState}
          </p>
        )}
      </SiteContainer>
    </section>
  );
}

function ServiceItem({ service }: { service: Service }) {
  const name = displayServiceName(service.name, service.duration);
  const { listPrice, body } = splitServiceDescription(
    service.description,
    service.price
  );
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
        <h3 className="mt-1.5 text-xl font-medium text-foreground text-balance break-words">
          {name}
        </h3>
        {body ? (
          <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-foreground/70 text-pretty">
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
          <AddToCartButton service={service} layout="card" />
        </div>
      </div>
    </li>
  );
}
