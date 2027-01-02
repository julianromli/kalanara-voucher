import type { VoucherStatus } from "@/lib/vouchers/status";

/**
 * Shared domain types for the public site and checkout.
 * Database row types live in `lib/database.types.ts`.
 */

/**
 * Resolved spa service category used by frontend rendering and filtering.
 */
export interface ServiceCategory {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly isActive: boolean;
}

type ServiceCategoryCode = "MASSAGE" | "FACIAL" | "BODY_TREATMENT" | "PACKAGE";

/**
 * Legacy category codes resolved to categories, for deterministic adapters
 * and fixtures.
 */
export const ServiceCategory = {
  MASSAGE: {
    id: "massage",
    slug: "massage",
    name: "Massage",
    isActive: true,
  },
  FACIAL: {
    id: "facial",
    slug: "facial",
    name: "Facial",
    isActive: true,
  },
  BODY_TREATMENT: {
    id: "body-treatment",
    slug: "body-treatment",
    name: "Body Treatment",
    isActive: true,
  },
  PACKAGE: {
    id: "package",
    slug: "package",
    name: "Package",
    isActive: true,
  },
} as const satisfies Record<ServiceCategoryCode, ServiceCategory>;

/**
 * Method of voucher delivery to recipient
 */
export enum DeliveryMethod {
  EMAIL = "EMAIL",
  WHATSAPP = "WHATSAPP",
  BOTH = "BOTH",
}

/**
 * Target recipient for voucher delivery
 */
export enum SendTo {
  PURCHASER = "PURCHASER",
  RECIPIENT = "RECIPIENT",
}

/**
 * Spa service offered by Kalanara Spa
 */
export interface Service {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** Duration of the service in minutes */
  readonly duration: number;
  /** Price in the local currency */
  readonly price: number;
  readonly category: ServiceCategory;
  /** URL to the service image */
  readonly image: string;
  /** Set on every service read from the catalog. */
  readonly kind?: "single" | "bundle";
  /** Regular selling price outside promotions. */
  readonly basePrice?: number;
  /** Reference price shown struck through; always above `price`. */
  readonly compareAtPrice?: number | null;
  /** Promotion that sets the current price. */
  readonly promotion?: { readonly id: string; readonly name: string; readonly endsAt: string } | null;
  readonly location?: string | null;
  /** Treatments one purchase gives: 1 for a single service. */
  readonly sessionCount?: number;
  readonly components?: readonly {
    readonly name: string;
    readonly quantity: number;
    readonly duration: number | null;
  }[];
}

/**
 * What the public voucher lookup reveals about a voucher.
 */
export interface PublicVoucherLookup {
  readonly code: string;
  readonly recipientName: string;
  readonly expiryDate: string;
  readonly isRedeemed: boolean;
  readonly amount: number;
  readonly service: {
    readonly name: string;
    readonly duration: number;
    readonly image: string;
  };
  /** "VOIDED" when the voucher was cancelled or its order refunded. */
  readonly status?: VoucherStatus;
  /** The treatments this voucher covers, in order. */
  readonly sessions?: { position: number; name: string; duration: number; redeemed: boolean }[];
}
