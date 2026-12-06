import Link from "next/link";
import Image from "next/image";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { SiteFooter } from "@/components/site-footer";
import { TrustFeatures } from "@/components/trust-features";
import { ServicesSection } from "@/components/services-section";
import { MeTimeSection } from "@/components/me-time-section";
import { FlashSaleTestimonials } from "@/components/flash-sale-testimonials";
import { SiteContainer } from "@/components/site-container";
import {
  getPublicLandingData,
  type PublicServiceWithCategory,
} from "@/lib/publicLandingData";
import type { Service } from "@/lib/types";
import { resolveServiceImageUrl } from "@/lib/utils/serviceImages";
import { btnLightClassName } from "@/lib/btn-light";
import { cn } from "@/lib/utils";

function adaptDBServiceToFrontend(dbService: PublicServiceWithCategory): Service {
  return {
    id: dbService.id,
    name: dbService.name,
    description: dbService.description ?? "",
    duration: dbService.duration,
    price: dbService.price,
    category: dbService.category_relation
      ? {
          id: dbService.category_relation.id,
          slug: dbService.category_relation.slug,
          name: dbService.category_relation.name,
          isActive: dbService.category_relation.is_active,
        }
      : {
          id: dbService.category_id ?? "",
          slug: "",
          name: "Layanan",
          isActive: true,
        },
    image: resolveServiceImageUrl(dbService.image_url),
  };
}

export default async function LandingPage() {
  const {
    services: dbServices,
    heroImageUrl: configuredHeroImageUrl,
    testimonials: activeTestimonials,
    landingCopy,
  } = await getPublicLandingData();

  const services = dbServices.map(adaptDBServiceToFrontend);
  const heroImageUrl =
    configuredHeroImageUrl ||
    "https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=1920&q=80";
  const hero = landingCopy.hero;

  return (
    <div className="min-h-screen flex flex-col">
      <section className="relative flex min-h-[100dvh] items-center overflow-hidden">
        <div className="absolute inset-0 bg-primary">
          <Image
            src={heroImageUrl}
            alt="Spa Background"
            fill
            sizes="100vw"
            priority
            className="object-cover opacity-50"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-primary/90 via-primary/40 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-primary via-transparent to-primary/30" />
        </div>

        <div className="relative z-10 w-full pt-20">
          <SiteContainer>
            <div className="flex max-w-3xl flex-col items-start">
              <p className="t-kicker mb-2 text-primary-foreground/75">
                {hero.eyebrow}
              </p>
              <h1 className="t-display mb-4 max-w-2xl text-[2.625rem] leading-[1.15] tracking-[-0.02em] text-primary-foreground min-[400px]:text-5xl min-[400px]:leading-[1.08] min-[400px]:tracking-[-0.03em] sm:text-6xl xl:text-7xl">
                {hero.titleLine1}
                <br />
                {hero.titleLine2Before}{" "}
                <em className="not-italic font-semibold">{hero.titleEmphasis}</em>
              </h1>
              <p className="t-lede mb-10 text-base text-primary-foreground/85 sm:text-lg md:text-xl">
                {hero.description}
              </p>
              <div className="flex w-full flex-col items-stretch gap-3 sm:w-auto sm:flex-row sm:items-center sm:gap-6">
                <a href="#services" className={cn(btnLightClassName, "px-7 py-3.5 text-base sm:text-lg")}>
                  {hero.primaryCta}
                  <HugeiconsIcon icon={ArrowRight01Icon} size={20} className="shrink-0" aria-hidden />
                </a>
                <Link
                  href="/verify"
                  className="inline-flex min-h-11 items-center justify-center text-base font-medium text-primary-foreground underline decoration-primary-foreground/40 decoration-[0.09em] underline-offset-[0.2em] [text-decoration-skip-ink:auto] transition-[text-decoration-color] duration-150 hover:decoration-primary-foreground"
                >
                  {hero.secondaryCta}
                </Link>
              </div>
            </div>
          </SiteContainer>
        </div>
      </section>

      <ServicesSection services={services} copy={landingCopy.services} />
      <MeTimeSection copy={landingCopy.meTime} />
      <FlashSaleTestimonials
        testimonials={activeTestimonials}
        copy={landingCopy.testimonials}
      />
      <TrustFeatures copy={landingCopy.trust} />
      <SiteFooter copy={landingCopy.footer} />
    </div>
  );
}
