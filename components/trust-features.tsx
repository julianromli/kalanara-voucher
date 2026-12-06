import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import {
  CalendarCheckIn01Icon,
  SecurityCheckIcon,
  Sent02Icon,
} from "@hugeicons/core-free-icons";
import { SiteContainer } from "@/components/site-container";
import type { TrustCopy } from "@/lib/landingCopy";

// One icon per fixed slot: delivery, validity, payment.
const TRUST_ICONS: IconSvgElement[] = [
  Sent02Icon,
  CalendarCheckIn01Icon,
  SecurityCheckIcon,
];

interface TrustFeaturesProps {
  copy: TrustCopy;
}

const TrustFeatures = ({ copy }: TrustFeaturesProps) => {
  return (
    <section
      id="trust"
      aria-labelledby="trust-title"
      className="scroll-mt-36 bg-primary py-16 text-primary-foreground md:py-20"
    >
      <SiteContainer>
        <div className="grid gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-16">
          <h2
            id="trust-title"
            className="font-serif text-3xl font-medium leading-tight text-balance sm:text-4xl"
          >
            {copy.title}
          </h2>

          <dl className="grid gap-8 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-primary-foreground/15">
            {copy.features.map((feature, index) => (
              <div
                key={`${feature.title}-${index}`}
                className="flex flex-col gap-2 sm:px-6 sm:first:pl-0 sm:last:pr-0"
              >
                <dt className="flex flex-col gap-4 text-lg font-medium">
                  <HugeiconsIcon
                    icon={TRUST_ICONS[index] ?? Sent02Icon}
                    size={22}
                    className="text-gold"
                    aria-hidden
                  />
                  {feature.title}
                </dt>
                <dd className="text-sm leading-relaxed text-primary-foreground/75 text-pretty">
                  {feature.description}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </SiteContainer>
    </section>
  );
};

export { TrustFeatures };
