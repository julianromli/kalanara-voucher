# App Directory (Next.js App Router)

## Purpose
Next.js 16 App Router pages and API routes. Public spa voucher platform + admin dashboard.

## Route Structure
```
app/
├── page.tsx           # Landing page (public catalog)
├── layout.tsx         # Root layout with providers
├── globals.css        # Tailwind + custom styles
├── loading.tsx        # Global loading skeleton
├── error.tsx          # Global error boundary
├── checkout/[id]/     # Voucher purchase flow
├── checkout/success/  # Payment success page (Public, Guest access)
├── voucher/[id]/      # Voucher detail page
├── verify/            # Voucher verification (public)
├── review/[id]/       # Post-redemption review
├── admin/             # Protected admin routes
│   ├── login/         # Admin authentication
│   ├── dashboard/     # Analytics & stats
│   ├── vouchers/      # Voucher management
│   └── services/      # Service CRUD
└── api/               # API routes
    ├── email/         # Resend email sending
    └── whatsapp/      # WhatsApp URL generation
```

## Page Patterns

### Client Components
```tsx
// Use "use client" for interactive pages
"use client";

import { useState } from "react";
import { useStore } from "@/context/StoreContext";

export default function PageName() {
  // hooks, state, handlers
}
```

### Dynamic Routes
```tsx
// app/checkout/[id]/page.tsx
interface PageProps {
  params: Promise<{ id: string }>;  // Next.js 16+ async params
}

export default function CheckoutPage({ params }: PageProps) {
  const { id } = use(params);  // React 19 use() hook
  // ...
}
```

### Loading States
- Create `loading.tsx` in route folder for Suspense fallback
- Use `@/components/ui/skeleton` for loading UI
- Example: `app/admin/loading.tsx`

### Error Handling
- Create `error.tsx` for route-level error boundaries
- Must be client component with `reset` function
- Example: `app/error.tsx`, `app/admin/error.tsx`

## API Routes

### Pattern
```tsx
// app/api/[feature]/route.ts
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    // validate, process
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return NextResponse.json({ success: false, error: "message" }, { status: 400 });
  }
}
```

### Existing APIs
| Route | Method | Purpose |
|-------|--------|---------|
| `/api/email/send-voucher` | POST | Send voucher via Resend |
| `/api/whatsapp/send-voucher` | POST | Generate WhatsApp URL |
| `/api/scalev/create-payment` | POST | Create Scalev payment link and return redirect URL |
| `/api/scalev/webhook` | POST | Webhook for Scalev payment notifications |
| `/api/orders/public-status` | POST | Reconcile and return public payment status |

### Webhook Pattern
```tsx
// Webhooks should ALWAYS return 200 to prevent retries (except server errors)
// Even for invalid/duplicate payloads, return 200 with error in body
return NextResponse.json({ status: "ok", message: "Already processed" });
```

## Admin Routes
- `proxy.ts` refreshes the Supabase session and redirects signed-out users (matcher: `/admin`, `/auth`, `/api/admin`, `/api/uploadthing` only)
- `(protected)/layout.tsx` resolves the admin with `getCurrentAdminAccess` and each page calls `requireAdminRouteAccess`; client components do NOT re-check auth
- `AuthContext` only carries the server-resolved user to client components (`useAuth().hasPermission`); login/logout are server actions in `lib/actions/auth.ts`
- Roles: `SUPER_ADMIN`, `MANAGER`, `STAFF`

## Key Files
| File | Purpose |
|------|---------|
| `layout.tsx` | Root providers (Toast); ThemeProvider lives in `admin/layout.tsx` |
| `page.tsx` | Landing with service catalog + animations |
| `globals.css` | Tailwind + animation keyframes + utility classes |
| `checkout/[id]/page.tsx` | Full checkout with delivery options |
| `checkout/success/page.tsx` | Order success & voucher display |
| `verify/page.tsx` | QR scanner + voucher verification |

## Animation System
Defined in `globals.css`:

### Keyframes
- `checkmarkPop` - Success indicator

### Utility Classes
```css
.animate-checkmark-pop     /* Success badge pop (review page) */
.btn-hover-lift            /* Button hover effect */
.card-hover-lift           /* Card hover effect */
.img-hover-zoom            /* Image zoom on hover */
```

### Usage Pattern
```tsx
// No page-load entrances: pages render in place (no fade-up, no stagger).
// Motion is for state changes the user causes (dialogs, toasts, hover, press).
<div className="animate-checkmark-pop">Success</div>
```

## Common Gotchas
- `params` is async in Next.js 16 - use `use(params)` or `await params`
- Admin auth is enforced on the server (proxy + layout + page); don't add client-side redirect guards
- Use `@/` imports, not relative `../../../`
- Images: Use `next/image` with proper `width`/`height` or `fill`
- `prefers-reduced-motion` is respected via media query in globals.css
