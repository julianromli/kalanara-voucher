"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import {
  Menu01Icon,
  Cancel01Icon,
  Shield01Icon,
  Ticket01Icon,
} from "@hugeicons/core-free-icons";
import { SiteContainer } from "@/components/site-container";
import { CartNavLink } from "@/components/cart-nav-link";
import { AnnouncementBar } from "@/components/announcement-bar";
import { btnLightClassName } from "@/lib/btn-light";
import { cn } from "@/lib/utils";

type NavItem = {
  href: string;
  label: string;
  icon?: IconSvgElement;
};

/**
 * "overlay": transparent with light text over a dark hero, turning solid once
 * the page scrolls. "solid": always the white bar, for pages without a dark
 * hero.
 *
 * A page under a shared layout (which cannot pass this prop per page) asks
 * for the solid bar by putting `data-navbar-solid` on any element; the
 * `nav-solid:` variant in globals.css matches it with CSS, so the first paint
 * is already right.
 */
export type NavbarVariant = "overlay" | "solid";

interface NavbarProps {
  announcementText?: string;
  announcementCountdownEndAt?: string;
  announcementCountdownEnabled?: boolean;
  variant?: NavbarVariant;
}

const navItems: NavItem[] = [
  { href: "/", label: "Beranda" },
  { href: "/#services", label: "Paket Voucher" },
  { href: "/verify", label: "Cek Voucher", icon: Shield01Icon },
];

/** Colour that follows the bar: light over the hero, dark once solid. */
const barText = "text-primary-foreground nav-solid:text-foreground";

export default function Navbar({
  announcementText,
  announcementCountdownEndAt,
  announcementCountdownEnabled = true,
  variant = "overlay",
}: NavbarProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [hasScrolled, setHasScrolled] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const isSolid = variant === "solid" || hasScrolled;

  useEffect(() => {
    if (variant === "solid") return;
    let scrolled: boolean | null = null;
    const handleScroll = () => {
      const next = window.scrollY > 20;
      if (next === scrolled) return;
      scrolled = next;
      setHasScrolled(next);
    };

    // Check initial scroll position
    handleScroll();

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
    };
  }, [variant]);

  // Close the mobile menu on Escape (focus back to the toggle) or on a tap
  // anywhere outside the header.
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setIsOpen(false);
      menuButtonRef.current?.focus();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (headerRef.current?.contains(event.target as Node)) return;
      setIsOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [isOpen]);

  return (
    <header
      ref={headerRef}
      data-nav-solid={isSolid ? "" : undefined}
      className="fixed top-0 z-50 flex w-full flex-col"
    >
      <AnnouncementBar
        text={announcementText}
        countdownEndAt={announcementCountdownEndAt}
        countdownEnabled={announcementCountdownEnabled}
      />
      <div
        className={cn(
          "w-full border-b transition-[background-color,border-color,color] ease-[var(--ease-out)]",
          "border-transparent bg-transparent duration-150",
          "nav-solid:border-border nav-solid:bg-background nav-solid:duration-250",
          barText
        )}
      >
        <SiteContainer>
          <div className="flex justify-between h-20 items-center">
            {/* Logo */}
            <Link
              href="/"
              className="flex min-h-11 items-center"
            >
              <div className="relative h-8 w-32">
                <Image
                  src="/logo-kalanara-light.png"
                  alt="Kalanara Spa"
                  fill
                  sizes="128px"
                  loading="eager"
                  className="object-contain opacity-100 transition-opacity duration-250 nav-solid:opacity-0 nav-solid:duration-150"
                />
                <Image
                  src="/logo-kalanara-dark.png"
                  alt=""
                  fill
                  sizes="128px"
                  loading="eager"
                  className="object-contain opacity-0 transition-opacity duration-150 nav-solid:opacity-100 nav-solid:duration-250"
                />
              </div>
            </Link>

            {/* Desktop Nav */}
            <nav
              aria-label="Menu utama"
              className="hidden lg:flex items-center space-x-8"
            >
              {navItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="flex min-h-11 items-center gap-1 font-medium text-primary-foreground/90 transition-colors duration-150 hover:text-primary-foreground nav-solid:text-foreground nav-solid:hover:text-foreground/70"
                >
                  {item.icon ? (
                    <HugeiconsIcon icon={item.icon} size={16} className="shrink-0" aria-hidden />
                  ) : null}
                  {item.label}
                </Link>
              ))}

              {/* Two looks for one CTA; only the one matching the bar is displayed. */}
              <Link
                href="/#services"
                className={cn(btnLightClassName, "btn-hover-lift px-5 nav-solid:hidden")}
              >
                <HugeiconsIcon icon={Ticket01Icon} size={18} aria-hidden />
                <span>Beli Voucher</span>
              </Link>
              <Link
                href="/#services"
                className="btn-hover-lift hidden min-h-11 items-center gap-2 rounded-lg bg-primary px-5 font-medium text-primary-foreground transition-[background-color,color,transform] duration-150 hover:bg-primary/90 nav-solid:flex"
              >
                <HugeiconsIcon icon={Ticket01Icon} size={18} aria-hidden />
                <span>Beli Voucher</span>
              </Link>
              <CartNavLink className="font-medium text-primary-foreground/90 transition-colors duration-150 hover:text-primary-foreground nav-solid:text-foreground nav-solid:hover:text-foreground/70" />
            </nav>

            {/* Mobile Menu Button */}
            <div
              className="flex items-center lg:hidden"
            >
              <CartNavLink
                className={cn(
                  "mr-2 min-w-11 justify-center font-medium transition-colors duration-150 max-[359px]:[&>span:nth-child(2)]:sr-only",
                  barText
                )}
              />
              <button
                ref={menuButtonRef}
                type="button"
                aria-expanded={isOpen}
                aria-controls="primary-mobile-menu"
                aria-label={isOpen ? "Tutup menu utama" : "Buka menu utama"}
                onClick={() => setIsOpen(!isOpen)}
                className={cn(
                  "inline-flex size-11 touch-manipulation items-center justify-center transition-colors duration-150",
                  barText
                )}
              >
                <HugeiconsIcon
                  icon={isOpen ? Cancel01Icon : Menu01Icon}
                  size={24}
                  aria-hidden
                />
              </button>
            </div>
          </div>
        </SiteContainer>
      </div>

      {/* Mobile menu: enters in 250ms, leaves in 150ms */}
      <nav
        id="primary-mobile-menu"
        aria-label="Menu utama"
        className={`absolute left-0 top-full w-full origin-top bg-background text-foreground shadow-lg transition-[opacity,transform,visibility] ease-[var(--ease-out)] motion-reduce:transform-none lg:hidden ${isOpen
          ? "visible translate-y-0 opacity-100 duration-250"
          : "invisible pointer-events-none -translate-y-2 opacity-0 duration-150"
          }`}
        inert={!isOpen}
      >
        <div className="flex flex-col p-2">
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setIsOpen(false)}
              className="flex min-h-12 items-center gap-2 rounded-lg px-3 font-medium touch-manipulation"
            >
              {item.icon ? (
                <HugeiconsIcon icon={item.icon} size={16} className="shrink-0" aria-hidden />
              ) : null}
              {item.label === "Cek Voucher" ? "Cek Voucher Kamu" : item.label}
            </Link>
          ))}
        </div>
      </nav>
    </header>
  );
}
