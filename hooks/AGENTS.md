# Hooks Directory

## Purpose
Custom React hooks for reusable logic across the application.

## Structure
```
hooks/
├── use-mobile.ts        # Mobile viewport detection
└── useMidtransSnap.ts   # Midtrans Snap payment popup integration
```

## Available Hooks

### useMobile (`use-mobile.ts`)
Detect mobile viewport for responsive behavior.

```tsx
import { useMobile } from "@/hooks/use-mobile";

function Component() {
  const isMobile = useMobile();
  
  return isMobile ? <MobileView /> : <DesktopView />;
}
```

### useMidtransSnap (`useMidtransSnap.ts`)
Midtrans Snap payment popup integration with dynamic script loading.

```tsx
import { useMidtransSnap } from "@/hooks/useMidtransSnap";

function CheckoutPage() {
  const { pay, isLoading, isReady, error } = useMidtransSnap({
    onSuccess: (result) => {
      console.log("Payment successful:", result.order_id);
      router.push(`/checkout/success?order=${result.order_id}`);
    },
    onPending: (result) => {
      console.log("Payment pending:", result.order_id);
      router.push(`/checkout/pending?order=${result.order_id}`);
    },
    onError: (result) => {
      console.error("Payment failed:", result);
      toast.error("Pembayaran gagal. Silakan coba lagi.");
    },
    onClose: () => {
      console.log("User closed payment popup");
    },
  });

  // Later, when you have a token from the API:
  pay(snapToken);
}
```

**Returns**: `{ pay, isLoading, isReady, error }`
- `pay(token)` - Open Snap payment popup with token
- `isLoading` - Whether Snap.js is loading
- `isReady` - Whether Snap.js is ready to use
- `error` - Error message if script failed to load

## Available Animation Classes
Defined in `app/globals.css`:

| Class | Effect |
|-------|--------|
| `animate-fade-slide-up` | Fade in + slide up 8px, 300ms |
| `animate-fade-slide-down` | Fade in + slide down 8px, 300ms |
| `animate-scale-in` | Scale from 0.95 to 1 + fade |
| `animate-slide-in-left` | Slide in from left 20px |
| `animate-stagger-1` to `-6` | Delay 40-320ms |
| `btn-hover-lift` | Button: 1px hover lift (fine pointers), `scale(0.97)` press |
| `card-hover-lift` | Card hover: shadow only |
| `img-hover-zoom` | Image hover: scale 1.03, 200ms |

## JIT Index
```bash
# Find hook usage
rg -n "useMobile|useMidtransSnap" app/ components/

# Find animation classes
rg -n "animate-fade|animate-scale|animate-stagger" app/ components/
```

## Common Gotchas
- Hooks require `"use client"` in consuming component
- Landing content must never start at `opacity-0` waiting for scroll; it has to render without JS
