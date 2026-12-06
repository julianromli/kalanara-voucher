import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { SiteContainer } from "@/components/site-container";
import type { MeTimeCopy } from "@/lib/landingCopy";
import { btnLightClassName } from "@/lib/btn-light";

interface MeTimeSectionProps {
  copy: MeTimeCopy;
}

export function MeTimeSection({ copy }: MeTimeSectionProps) {
  return (
    <section
      id="me-time-gift"
      aria-labelledby="me-time-title"
      className="scroll-mt-36 border-t border-border bg-background py-20 md:py-28"
    >
      <SiteContainer>
        <div className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
          <div className="flex max-w-prose flex-col lg:sticky lg:top-36 lg:self-start">
            <p className="t-kicker mb-2 text-primary">
              {copy.eyebrow}
            </p>
            <h2
              id="me-time-title"
              className="t-title mb-4 text-3xl text-foreground sm:text-4xl"
            >
              {copy.titleBefore}{" "}
              <em className="not-italic font-semibold">
                {copy.titleEmphasis}
              </em>
            </h2>
            <p className="t-lede text-lg text-foreground/70">
              {copy.description}
            </p>
          </div>

          <ul className="divide-y divide-border border-y border-border">
            {copy.personas.map((persona, index) => (
              <li key={`${persona.label}-${index}`} className="py-6 sm:py-8">
                <blockquote>
                  <p className="text-xl font-medium leading-[1.35] tracking-[-0.01em] text-foreground text-pretty sm:text-2xl">
                    {persona.quote}
                  </p>
                </blockquote>
                <p className="mt-3 text-sm text-foreground/65">{persona.label}</p>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-20 rounded-xl bg-primary px-6 py-10 text-primary-foreground sm:px-10 md:mt-28 md:px-14 md:py-14">
          <div className="grid gap-8 lg:grid-cols-2 lg:items-end lg:gap-16">
            <div className="flex flex-col">
              <p className="t-kicker mb-2 text-primary-foreground/70">
                {copy.ctaEyebrow}
              </p>
              <h3 className="t-title text-2xl tracking-[-0.01em] leading-[1.25] sm:text-3xl sm:leading-[1.2] sm:tracking-[-0.02em] md:text-4xl md:leading-[1.15]">
                {copy.ctaTitleBefore}{" "}
                <em className="not-italic font-semibold">{copy.ctaTitleEmphasis}</em>
                {/^[.,;:!?]/.test(copy.ctaTitleAfter) ? "" : " "}
                {copy.ctaTitleAfter}
              </h3>
            </div>
            <div className="flex flex-col items-start gap-6">
              <div className="flex max-w-prose flex-col gap-3 text-base leading-[1.55] text-primary-foreground/80 md:text-lg">
                <p className="text-pretty">{copy.ctaBody}</p>
                <p className="font-medium text-primary-foreground">
                  {copy.ctaHighlight}
                </p>
              </div>
              <a href="#services" className={btnLightClassName}>
                {copy.ctaButton}
                <HugeiconsIcon icon={ArrowRight01Icon} size={20} className="shrink-0" aria-hidden />
              </a>
            </div>
          </div>
        </div>
      </SiteContainer>
    </section>
  );
}
