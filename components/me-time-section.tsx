import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { SiteContainer } from "@/components/site-container";
import type { MeTimeCopy } from "@/lib/landingCopy";

interface MeTimeSectionProps {
  copy: MeTimeCopy;
}

export function MeTimeSection({ copy }: MeTimeSectionProps) {
  return (
    <section
      id="me-time-gift"
      aria-labelledby="me-time-title"
      className="scroll-mt-36 bg-background py-20 md:py-28"
    >
      <SiteContainer>
        <div className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
          <div className="flex max-w-xl flex-col gap-4 lg:sticky lg:top-36 lg:self-start">
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-gold-ink">
              {copy.eyebrow}
            </p>
            <h2
              id="me-time-title"
              className="font-serif text-3xl font-medium leading-tight text-foreground text-balance sm:text-4xl"
            >
              {copy.titleBefore}{" "}
              <em className="italic text-primary dark:text-gold-ink">
                {copy.titleEmphasis}
              </em>
            </h2>
            <p className="text-lg leading-relaxed text-foreground/70 text-pretty">
              {copy.description}
            </p>
          </div>

          <ul className="divide-y divide-border border-y border-border">
            {copy.personas.map((persona, index) => (
              <li key={`${persona.label}-${index}`} className="py-6 sm:py-8">
                <blockquote>
                  <p className="font-serif text-xl leading-snug text-foreground text-pretty sm:text-2xl">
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
            <div className="flex flex-col gap-4">
              <p className="text-xs font-medium uppercase tracking-[0.2em] text-primary-foreground/70">
                {copy.ctaEyebrow}
              </p>
              <h3 className="font-serif text-2xl font-medium leading-tight text-balance sm:text-3xl md:text-4xl">
                {copy.ctaTitleBefore}{" "}
                <em className="italic text-gold">{copy.ctaTitleEmphasis}</em>{" "}
                {copy.ctaTitleAfter}
              </h3>
            </div>
            <div className="flex flex-col items-start gap-6">
              <div className="flex flex-col gap-3 text-base leading-relaxed text-primary-foreground/80 md:text-lg">
                <p className="text-pretty">{copy.ctaBody}</p>
                <p className="font-medium text-primary-foreground">
                  {copy.ctaHighlight}
                </p>
              </div>
              <a href="#services" className="btn-gold">
                {copy.ctaButton}
                <HugeiconsIcon icon={ArrowRight01Icon} size={20} aria-hidden />
              </a>
            </div>
          </div>
        </div>
      </SiteContainer>
    </section>
  );
}
