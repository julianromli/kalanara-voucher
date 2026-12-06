import { SiteContainer } from "@/components/site-container";
import type { Testimonial } from "@/lib/database.types";
import type { TestimonialsCopy } from "@/lib/landingCopy";
import { initialsFromName } from "@/lib/utils/serviceDisplay";

interface FlashSaleTestimonialsProps {
  testimonials: Testimonial[];
  copy: TestimonialsCopy;
}

function stripWrappingQuotes(quote: string) {
  return quote.trim().replace(/^["“”]+|["“”]+$/g, "");
}

export function FlashSaleTestimonials({
  testimonials,
  copy,
}: FlashSaleTestimonialsProps) {
  if (!testimonials || testimonials.length === 0) return null;

  return (
    <section
      id="testimonials"
      aria-labelledby="testimonials-title"
      className="scroll-mt-36 bg-sand-50 py-20 dark:bg-card md:py-28"
    >
      <SiteContainer>
        <div className="mb-10 flex max-w-2xl flex-col gap-3 md:mb-14">
          <h2
            id="testimonials-title"
            className="font-serif text-3xl font-medium leading-tight text-foreground text-balance sm:text-4xl"
          >
            {copy.titleBefore}{" "}
            <em className="italic text-gold-ink">{copy.titleEmphasis}</em>
          </h2>
          <p className="text-lg leading-relaxed text-foreground/70 text-pretty">
            {copy.description}
          </p>
        </div>

        <ul className="grid gap-4 md:grid-cols-2 lg:gap-6">
          {testimonials.map((t) => {
            const initials =
              t.initials?.trim().slice(0, 2).toUpperCase() ||
              initialsFromName(t.name);

            return (
              <li key={t.id}>
                <figure className="surface-raised flex h-full flex-col gap-6 rounded-xl p-6 sm:p-8">
                  {t.for_text ? (
                    <span className="self-start rounded-full bg-primary/[0.08] px-3 py-1 text-xs font-medium text-primary dark:bg-primary-foreground/10 dark:text-primary-foreground">
                      {t.for_text}
                    </span>
                  ) : null}
                  <blockquote className="text-lg leading-relaxed text-foreground text-pretty">
                    <p>“{stripWrappingQuotes(t.quote)}”</p>
                  </blockquote>
                  <figcaption className="mt-auto flex items-center gap-3">
                    <span
                      aria-hidden="true"
                      className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-medium tracking-wide text-primary-foreground"
                    >
                      {initials}
                    </span>
                    <span className="flex flex-col">
                      <span className="font-medium text-foreground">{t.name}</span>
                      <span className="text-sm text-foreground/65">{t.location}</span>
                    </span>
                  </figcaption>
                </figure>
              </li>
            );
          })}
        </ul>
      </SiteContainer>
    </section>
  );
}
