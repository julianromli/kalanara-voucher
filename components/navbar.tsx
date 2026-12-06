"use client";

import { useState, useEffect } from "react";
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

type NavItem = {
  href: string;
  label: string;
  icon?: IconSvgElement;
};

interface NavbarProps {
  announcementText?: string;
  announcementCountdownEndAt?: string;
  announcementCountdownEnabled?: boolean;
}

export default function Navbar({
  announcementText,
  announcementCountdownEndAt,
  announcementCountdownEnabled = true,
}: NavbarProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 20);
    };

    // Check initial scroll position
    handleScroll();

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
    };
  }, []);

  const navItems: NavItem[] = [
    { href: "/", label: "Beranda" },
    { href: "/#services", label: "Paket Voucher" },
    { href: "/verify", label: "Cek Voucher", icon: Shield01Icon },
  ];

  return (
    <header
      className="fixed top-0 z-50 flex w-full flex-col"
    >
      <AnnouncementBar
        text={announcementText}
        countdownEndAt={announcementCountdownEndAt}
        countdownEnabled={announcementCountdownEnabled}
      />
      <div
        className={`w-full transition-[background-color,border-color,color,box-shadow] duration-200 ease-[var(--ease-out)] ${isScrolled
            ? "bg-background border-b border-border text-foreground"
            : "bg-transparent border-b border-transparent text-primary-foreground"
          }`}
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
                  className={`object-contain transition-opacity duration-200 ${
                    isScrolled ? "opacity-0" : "opacity-100"
                  }`}
                  priority
                />
                <Image
                  src="/logo-kalanara-dark.png"
                  alt="Kalanara Spa"
                  fill
                  sizes="128px"
                  className={`object-contain transition-opacity duration-200 ${
                    isScrolled ? "opacity-100" : "opacity-0"
                  }`}
                  priority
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
                  className={`flex min-h-11 items-center gap-1 font-medium transition-colors duration-150 ${isScrolled
                      ? "text-foreground hover:text-foreground/70"
                      : "text-primary-foreground/90 hover:text-primary-foreground"
                    }`}
                >
                  {item.icon ? (
                    <HugeiconsIcon icon={item.icon} size={16} className="shrink-0" aria-hidden />
                  ) : null}
                  {item.label}
                </Link>
              ))}

              <Link
                href="/#services"
                className={`btn-hover-lift flex min-h-11 items-center gap-2 rounded-lg px-5 font-medium transition-[background-color,color,transform] duration-150 ${isScrolled
                    ? "bg-primary text-primary-foreground hover:bg-primary/90"
                    : "bg-gold text-gold-foreground hover:bg-gold-hover"
                  }`}
              >
                <HugeiconsIcon icon={Ticket01Icon} size={18} aria-hidden />
                <span>Beli Voucher</span>
              </Link>
              <CartNavLink
                className={`font-medium transition-colors duration-150 ${isScrolled
                    ? "text-foreground hover:text-foreground/70"
                    : "text-primary-foreground/90 hover:text-primary-foreground"
                  }`}
              />
            </nav>

            {/* Mobile Menu Button */}
            <div
              className="flex items-center lg:hidden"
            >
              <CartNavLink
                className={`mr-2 min-w-11 justify-center font-medium transition-colors duration-150 max-[359px]:[&>span:nth-child(2)]:sr-only ${isScrolled ? "text-foreground" : "text-primary-foreground"}`}
              />
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls="primary-mobile-menu"
                aria-label={isOpen ? "Tutup menu utama" : "Buka menu utama"}
                onClick={() => setIsOpen(!isOpen)}
                className={`inline-flex size-11 touch-manipulation items-center justify-center transition-colors duration-150 ${isScrolled ? "text-foreground" : "text-primary-foreground"
                  }`}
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

      {/* Mobile Menu with slide animation */}
      <nav
        id="primary-mobile-menu"
        aria-label="Menu utama"
        className={`absolute left-0 top-full w-full origin-top bg-background text-foreground shadow-lg transition-[opacity,transform,visibility] ease-[var(--ease-out)] motion-reduce:transform-none lg:hidden ${isOpen
          ? "visible translate-y-0 opacity-100 duration-200"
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
