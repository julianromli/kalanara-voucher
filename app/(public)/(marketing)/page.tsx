import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { SiteFooter } from "@/components/site-footer";
import { TrustFeatures } from "@/components/trust-features";
import { pickSurpriseGifts, ServicesSection } from "@/components/services-section";
import { MeTimeSection } from "@/components/me-time-section";
import { FlashSaleTestimonials } from "@/components/flash-sale-testimonials";
import { SiteContainer } from "@/components/site-container";
import { getPublicLandingData } from "@/lib/publicLandingData";
import { toService } from "@/lib/publicServices";
import { btnLightClassName } from "@/lib/btn-light";
import { cn } from "@/lib/utils";
import { PromoCountdown } from "@/components/promo-countdown";
import { getPromoCountdownEndAt } from "@/lib/promoCountdown";
import { getSharePreviewCopy, getSurpriseCopy } from "@/lib/seasonalPromoCopy";
import { NewYearFireworks } from "@/components/new-year-fireworks";
import { NewYearSurprise } from "@/components/new-year-surprise";
import { metadata as siteMetadata } from "@/app/layout";
import { CartPriceSync } from "@/app/(public)/(marketing)/cart-price-sync";

/** During a seasonal promo, links shared to WhatsApp and social say so. */
export async function generateMetadata(): Promise<Metadata> {
  const preview = getSharePreviewCopy(await getPromoCountdownEndAt());
  if (!preview) return {};
  return {
    openGraph: { ...siteMetadata.openGraph, ...preview },
    twitter: { ...siteMetadata.twitter, ...preview },
  };
}

export default async function LandingPage() {
  const [
    {
      services: dbServices,
      heroImageUrl: configuredHeroImageUrl,
      testimonials: activeTestimonials,
      landingCopy,
    },
    promoEndAt,
  ] = await Promise.all([getPublicLandingData(), getPromoCountdownEndAt()]);

  const services = dbServices.map(toService);
  const heroImageUrl =
    configuredHeroImageUrl ||
    "https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=1920&q=80";
  const hero = landingCopy.hero;
  const surprise = getSurpriseCopy(promoEndAt);

  return (
    <div className="min-h-screen flex flex-col">
      <section className="relative flex min-h-[100dvh] items-center overflow-hidden">
        <div className="absolute inset-0 bg-primary">
          <Image
            src={heroImageUrl}
            alt="Spa Background"
            fill
            sizes="100vw"
            preload
            className="object-cover opacity-50"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-primary/90 via-primary/40 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-primary via-transparent to-primary/30" />
          {surprise ? <NewYearFireworks text={surprise.year} /> : null}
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
              {promoEndAt ? (
                <PromoCountdown endAt={promoEndAt} variant="hero" className="mt-10" />
              ) : null}
            </div>
          </SiteContainer>
        </div>
      </section>

      <CartPriceSync services={services} />
      <ServicesSection
        services={services}
        copy={landingCopy.services}
        promoEndAt={promoEndAt}
      />
      <MeTimeSection copy={landingCopy.meTime} />
      <FlashSaleTestimonials
        testimonials={activeTestimonials}
        copy={landingCopy.testimonials}
      />
      <TrustFeatures copy={landingCopy.trust} />
      <SiteFooter copy={landingCopy.footer} />
      {surprise && promoEndAt ? (
        <NewYearSurprise
          copy={surprise}
          gifts={pickSurpriseGifts(services)}
          endAt={promoEndAt}
        />
      ) : null}
    </div>
  );
}
