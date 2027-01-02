# Lib Directory

## Purpose
Shared utilities, TypeScript types, Server Actions, and Supabase client configuration.

## Structure
```
lib/
├── types.ts           # Shared domain types (Service, ServiceCategory, DeliveryMethod, SendTo, PublicVoucherLookup)
├── constants.ts       # App config, service data, formatters
├── utils.ts           # Generic utilities (cn for classnames)
├── database.types.ts  # Supabase generated types
├── cache-tags.ts      # Cache tag constants (use these, never string literals)
├── app-url.ts         # appUrl() / tryAppUrl(): NEXT_PUBLIC_APP_URL without trailing slash
├── phone.ts           # normalizeIndonesianPhone(): the one phone normalizer
├── email-address.ts   # Email validation, canonicalEmailAddress(), sameEmailAddress()
├── pdf.ts             # PDF voucher generation (assets memoized per process)
├── actions/           # Server Actions ("use server": admin-guarded, callable from the browser)
├── scalev/            # Scalev payment gateway integration
│   ├── config.ts      # Environment-aware configuration
│   ├── types.ts       # Scalev-specific TypeScript types
│   ├── client.ts      # HTTP client for Scalev API
│   └── checkout-config.ts # Checkout payment options ("use cache", minutes)
├── payment/           # Payment processing (server-only modules)
│   ├── order-reads.ts         # Webhook order lookup, order items
│   ├── order-shape.ts         # Canonical order selects and mapping
│   ├── voucher-reads.ts       # Public voucher reads (PDF route, public lookup)
│   ├── voucher-writes.ts      # Voucher issuance through issue_order_vouchers()
│   ├── voucher-service.ts     # Create & deliver vouchers on payment success
│   └── public-voucher-delivery.ts # Send voucher email / build wa.me link in-process
├── email/             # Voucher email rendering and sending (Resend)
├── supabase/          # Supabase client setup
│   ├── client.ts      # Browser client (anon key)
│   ├── server.ts      # Server client (cookies)
│   ├── admin.ts       # Service-role client (server-only)
│   └── proxy.ts       # Session refresh used by the root proxy.ts
└── utils/             # Feature-specific utilities
    └── whatsapp.ts    # WhatsApp URL generation
```

## Types (`types.ts`)

Only types the app imports live here: `Service`, `ServiceCategory` (interface
plus legacy code constants), `DeliveryMethod`, `SendTo`, `PublicVoucherLookup`.
Row types come from `database.types.ts`. Add a type here only when it is used.

## Server Actions (`actions/`)

### Pattern
```typescript
// lib/actions/feature.ts
"use server";

import { requireAdminPermission } from "@/lib/auth/admin-rbac-server";
import { getAdminClient } from "@/lib/supabase/admin";

export async function updateFeature(id: string, data: FeatureUpdate) {
  await requireAdminPermission(AdminPermission.FEATURE_MANAGE);
  const { data: result, error } = await getAdminClient()
    .from("table_name")
    .update(data)
    .eq("id", id)
    .select()
    .single();

  if (error) throw error;
  return result;
}
```

Every export of a `"use server"` file is a public endpoint. Service-role reads
that are not admin-guarded (webhook lookups, public voucher reads) belong in
`server-only` modules under `lib/payment/`, not in `actions/`.

## Supabase Clients

### Browser Client (`client.ts`)
```typescript
import { createBrowserClient } from "@/lib/supabase/client";
// Use in client components, uses anon key
```

### Server Client (`server.ts`)
```typescript
import { createServerClient } from "@/lib/supabase/server";
// Use in Server Actions/API routes, can use service role
```

## Constants (`constants.ts`)

### APP_CONFIG
```typescript
APP_CONFIG.voucherValidity  // 180 days
APP_CONFIG.currency         // "IDR"
```

### Formatters
```typescript
formatCurrency(450000)  // "Rp 450.000"
formatDate(date)        // "28 Nov 2025"
```

### Mock Services
`MOCK_SERVICES` array - fallback data if Supabase fails

## Utilities

### `utils.ts`
```typescript
cn(...classes)  // Tailwind class merger
```

### `utils/whatsapp.ts`
```typescript
generateWhatsAppUrl(data)    // wa.me URL with message
generateVoucherMessage(data) // Formatted voucher message
```

### `phone.ts`, `email-address.ts`, `app-url.ts`
```typescript
normalizeIndonesianPhone("0812-3456-7890") // "6281234567890"
canonicalEmailAddress(" A@B.com ")          // "a@b.com"
appUrl()                                   // throws when NEXT_PUBLIC_APP_URL is unset
```

### `pdf.ts`
```typescript
generateVoucherPDF(voucher)  // Returns jspdf document
```

### `scalev/` (Payment Gateway)
```typescript
// config.ts
getScalevConfig()                  // Get environment-aware config

// client.ts
createScalevOrder(request)         // Create Scalev order
createScalevPaymentIntent(orderId) // Create payment intent for checkout
```

### `payment/` (Payment Processing)
```typescript
// voucher-service.ts
createVoucherOnPaymentSuccess(order)  // Create & deliver vouchers after payment
// public-voucher-delivery.ts
sendVoucherEmail(orderId, token, itemId?, audience?) // Renders the PDF: callers' routes
sendVoucherWhatsApp(orderId, token, itemId?)         // must be in VOUCHER_PDF_SERVER_ROUTES
```

## JIT Index
```bash
# Find type definition
rg -n "export (interface|type|enum)" lib/types.ts

# Find server action
rg -n "export async function" lib/actions/

# Find Supabase table query
rg -n "\.from\(" lib/

# Find constant
rg -n "export const" lib/constants.ts

# Find utility function
rg -n "export function" lib/utils/
```

## Common Gotchas
- Server Actions MUST have `"use server"` at top
- Cache tags: import from `lib/cache-tags.ts` (e.g. `DASHBOARD_STATS_CACHE_TAG`)
- A route that renders the voucher PDF (directly or via voucher delivery) must be listed in `VOUCHER_PDF_SERVER_ROUTES` (`lib/voucher-pdf-assets.ts`)
- Use `getAdminClient()` (`lib/supabase/admin.ts`) for service-role operations
- Database types in `database.types.ts` are auto-generated - don't edit manually
- Always handle Supabase errors: `if (error) throw error`
- Phone numbers: Use `normalizeIndonesianPhone()` (`lib/phone.ts`) to normalize to 62… digits
- Currency: Use `formatCurrency()` for IDR display (Rp xxx.xxx)

## Database Migration Notes
- When renaming columns, update `lib/database.types.ts` manually OR regenerate via:
  ```bash
  bunx supabase gen types typescript --project-id PROJECT_ID > lib/database.types.ts
  ```
- Test files with mock data must also be updated when column names change
- Migrations stored in `lib/supabase/migrations/` - run manually via Supabase SQL Editor
- Read `docs/database-design.md` before changing the schema. Do not use columns marked `DEPRECATED`.
- Read orders through `lib/payment/order-shape.ts`. Change payment and voucher state only through the database functions.
- Data-only CMS updates cannot purge Next.js `LANDING_CMS_CACHE_TAG`. After a footer seed rewrite, redeploy or save Footer in `/admin/crm` so `updateLandingCopySection()` calls `updateTag()`.
