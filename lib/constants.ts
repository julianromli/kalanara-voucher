import { DEFAULT_VOUCHER_VALIDITY_MONTHS } from "@/lib/payment/voucher-expiry";

// ============================================================================
// App Configuration
// ============================================================================

export const APP_CONFIG = {
  name: "Kalanara Spa",
  tagline: "Harmony in Every Touch",
  description:
    "Experience the art of relaxation at Kalanara Spa. Gift wellness and serenity with our exclusive spa vouchers.",
  contact: {
    phone: "+62 851-1708-9696",
    email: "hello@kalanaraspa.com",
    address: "Jl. Raya Ubud No. 88, Ubud, Bali 80571, Indonesia",
  },
  social: {
    instagram: "https://instagram.com/kalanaraspa",
    facebook: "https://facebook.com/kalanaraspa",
    whatsapp: "https://wa.me/6285117089696",
  },
  voucherValidityMonths: DEFAULT_VOUCHER_VALIDITY_MONTHS,
  currency: "IDR",
  currencySymbol: "Rp",
  defaultAvatarUrl: "https://github.com/haydenbleasel.png",
} as const;

// ============================================================================
// Utility Functions
// ============================================================================

const currencyFormatter = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: APP_CONFIG.currency,
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

export function formatCurrency(amount: number): string {
  return currencyFormatter.format(amount);
}
