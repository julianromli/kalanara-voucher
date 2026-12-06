"use client";

// Client component only because the copyright year is read at render time;
// under cacheComponents a server-side `new Date()` would need its own cache.
import Image from "next/image";
import Link from "next/link";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import {
  ArrowRight01Icon,
  InstagramIcon,
  TiktokIcon,
  WhatsappIcon,
} from "@hugeicons/core-free-icons";
import type { FooterCopy, FooterSocialPlatform } from "@/lib/landingCopy";
import { btnLightClassName } from "@/lib/btn-light";
import { cn } from "@/lib/utils";
import { SiteContainer } from "@/components/site-container";

const SOCIAL_ICONS: Record<FooterSocialPlatform, IconSvgElement> = {
  Instagram: InstagramIcon,
  WhatsApp: WhatsappIcon,
  TikTok: TiktokIcon,
};

function isExternal(href: string) {
  return /^https:\/\//i.test(href);
}

interface SiteFooterProps {
  copy: FooterCopy;
}

export function SiteFooter({ copy }: SiteFooterProps) {
  const visibleSocial = copy.social.filter((link) => link.href.trim() !== "");

  return (
    <footer id="footer" className="scroll-mt-36 bg-background pt-16 md:pt-24">
      <SiteContainer>
        <div className="grid gap-8 rounded-xl bg-primary px-6 py-10 text-primary-foreground sm:px-10 md:px-14 md:py-14 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <div className="flex max-w-2xl flex-col gap-4">
            <h2 className="t-title text-4xl md:text-5xl md:leading-[1.08] md:tracking-[-0.03em]">
              {copy.ctaTitleBefore}{" "}
              <em className="not-italic font-semibold">{copy.ctaEmphasis}</em>
            </h2>
            <p className="t-lede text-lg text-primary-foreground/80">
              {copy.ctaDescription}
            </p>
          </div>
          <Link href="/#services" className={cn(btnLightClassName, "self-start lg:self-end")}>
            {copy.ctaButton}
            <HugeiconsIcon icon={ArrowRight01Icon} size={20} className="shrink-0" aria-hidden />
          </Link>
        </div>

        <div className="grid gap-10 py-14 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:py-16">
          <div className="flex flex-col gap-4">
            <Image
              src="/logo-kalanara-dark.png"
              alt="Kalanara Spa"
              width={128}
              height={33}
              className="h-auto w-32 dark:hidden"
            />
            <Image
              src="/logo-kalanara-light.png"
              alt="Kalanara Spa"
              width={128}
              height={33}
              className="hidden h-auto w-32 dark:block"
            />
          </div>

          <nav aria-label="Tautan footer" className="grid grid-cols-2 gap-8">
            {copy.columns.map((section, index) => (
              <div key={`footer-column-${index}`} className="flex flex-col gap-2">
                <h3 className="text-sm font-medium text-foreground/65">
                  {section.title}
                </h3>
                <ul className="flex flex-col">
                  {section.links.map((link, linkIndex) => (
                    <li key={`footer-column-${index}-link-${linkIndex}`}>
                      {isExternal(link.href) ? (
                        <a
                          href={link.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="footer-link"
                        >
                          {link.name}
                        </a>
                      ) : (
                        <Link href={link.href} className="footer-link">
                          {link.name}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <div className="flex flex-col-reverse items-start justify-between gap-4 border-t border-border py-6 sm:flex-row sm:items-center">
          <p className="text-sm text-foreground/65">
            © {new Date().getFullYear()} {copy.copyright}
          </p>
          {visibleSocial.length > 0 ? (
            <ul className="-ml-3 flex items-center sm:ml-0 sm:-mr-3">
              {visibleSocial.map((link) => (
                <li key={link.label}>
                  <a
                    aria-label={`Kalanara Spa di ${link.label}`}
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex size-11 items-center justify-center rounded-full text-foreground/70 transition-colors duration-150 hover:text-foreground"
                  >
                    <HugeiconsIcon
                      icon={SOCIAL_ICONS[link.label as FooterSocialPlatform] ?? InstagramIcon}
                      size={20}
                      aria-hidden
                    />
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </SiteContainer>
    </footer>
  );
}
