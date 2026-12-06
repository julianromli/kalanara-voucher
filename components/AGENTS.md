# Components Directory

## Purpose
Shared React components including shadcn/ui primitives, custom components, and admin dashboard components.

## Structure
```
components/
├── ui/                   # shadcn/ui components (17 components)
│   ├── button.tsx        # Button with variants
│   ├── input.tsx         # Form input
│   ├── card.tsx          # Card container
│   ├── dialog.tsx        # Modal dialog
│   ├── select.tsx        # Dropdown select
│   ├── calendar.tsx      # Date picker calendar
│   ├── sidebar.tsx       # Sidebar navigation (shadcn)
│   ├── sheet.tsx         # Slide-out panel
│   ├── table.tsx         # Data table
│   ├── tooltip.tsx       # Hover tooltip
│   ├── popover.tsx       # Floating popover
│   └── skeleton.tsx      # Loading skeleton
├── admin/                # Admin dashboard components
│   ├── sidebar.tsx       # Admin navigation sidebar
│   ├── dashboard-header.tsx
│   ├── stat-card.tsx     # KPI stat display
│   ├── chart-card.tsx    # Recharts wrapper
│   ├── recent-orders.tsx # Orders table
│   └── voucher-summary.tsx
├── navbar.tsx            # Public site navigation (scroll-aware)
├── site-footer.tsx       # Public footer (CMS-driven CTA, 2 link columns, socials)
├── trust-features.tsx    # Trust indicators section
├── qr-scanner.tsx        # QR code scanner (camera + file)
├── theme-provider.tsx    # next-themes provider
└── theme-toggle.tsx      # Dark/light mode toggle
```

## shadcn/ui Components

### Installation
```bash
bunx shadcn@latest add [component-name]
```

### Usage Pattern
```tsx
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";

<Button variant="outline" size="sm">Click</Button>
<Input placeholder="Enter text" className="w-full" />
```

### Available Components
| Component | Variants/Props |
|-----------|---------------|
| `Button` | `variant`: default, outline, ghost, destructive; `size`: default, sm, lg |
| `Input` | Standard input with Tailwind styling |
| `Card` | `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter` |
| `Dialog` | `Dialog`, `DialogTrigger`, `DialogContent`, `DialogHeader`, `DialogTitle` |
| `Select` | `Select`, `SelectTrigger`, `SelectContent`, `SelectItem`, `SelectValue` |
| `Sheet` | Slide-out panel for mobile menus |
| `Sidebar` | Navigation sidebar with collapsible sections |
| `Table` | `Table`, `TableHeader`, `TableBody`, `TableRow`, `TableCell` |
| `Calendar` | Date picker with react-day-picker |
| `Tooltip` | Hover tooltip with Radix |
| `Skeleton` | Loading placeholder with `className` for sizing |

### Adding New shadcn Components
```bash
bunx shadcn@latest add [name]
```

## Custom Components

### Navbar (`navbar.tsx`)
- Scroll-aware with transparent → solid transition (500ms)
- Color system: `text-primary-foreground` over hero, `text-foreground` when scrolled
- No entrance animation; colour transitions only (150-200ms)
- Mobile menu: opacity + 8px translate, `inert` while closed
- Hidden on `/voucher` routes

### Footer (`site-footer.tsx`)
- Copy comes from `landing_footer` (admin CRM > Landing > Footer)
- 2 link columns (Voucher, Bantuan) + Instagram / WhatsApp / TikTok icons; empty URLs hide the icon
- `layoutVersion: 2` in stored JSON; older 4-column JSON falls back to defaults
- No newsletter form, no entrance animation

### Trust Features (`trust-features.tsx`)
- Server component, flat brand-green band, hairline-divided `dl` of 3 points
- Copy comes from `landing_trust`; no blur, glass or scroll animation
- Icons: Zap, CalendarCheck, ShieldCheck

### QR Scanner (`qr-scanner.tsx`)
```tsx
import { QRScanner } from "@/components/qr-scanner";

<QRScanner
  onScan={(code) => handleCode(code)}
  onError={(error) => console.error(error)}
/>
```
- Camera scanning with jsqr
- File upload support
- Clipboard paste support

### Admin Components (`admin/`)
| Component | Purpose |
|-----------|---------|
| `sidebar.tsx` | Admin navigation with collapsible menu |
| `stat-card.tsx` | KPI display with icon + value |
| `chart-card.tsx` | Recharts line/bar chart wrapper |
| `recent-orders.tsx` | Latest orders table |
| `voucher-summary.tsx` | Voucher status breakdown |
| `dashboard-header.tsx` | Page header with title + actions |

## Component Patterns

### Client Component with Props
```tsx
"use client";

interface ComponentProps {
  title: string;
  onAction?: () => void;
  children?: React.ReactNode;
}

export function Component({ title, onAction, children }: ComponentProps) {
  return (
    <div className="...">
      <h2>{title}</h2>
      {children}
      {onAction && <Button onClick={onAction}>Action</Button>}
    </div>
  );
}
```

### Using Lucide Icons
```tsx
import { Check, X, Loader2, ChevronDown } from "lucide-react";

<Check className="size-4 text-green-600" />
<Loader2 className="size-4 animate-spin" />
```

## Styling Conventions

### Tailwind Classes
- Use `size-x` instead of `w-x h-x` when equal
- Use `gap-x` instead of margins for flex/grid spacing
- Custom colors: `sage-*`, `sand-*` (defined in globals.css)

### Class Merging
```tsx
import { cn } from "@/lib/utils";

<div className={cn(
  "base-classes",
  condition && "conditional-classes",
  className
)} />
```

## JIT Index
```bash
# Find component export
rg -n "export (function|const)" components/

# Find shadcn component usage
rg -n "from \"@/components/ui" app/

# Find icon usage
rg -n "from \"lucide-react\"" components/ app/

# Find admin component
rg -n "export" components/admin/

# Find animation usage
rg -n "animate-" components/
```

## Common Gotchas
- shadcn components are copied, not imported from package - edit directly if needed
- Always use `cn()` for conditional classes
- Lucide icons: use `size-x` class, not `width`/`height` props
- Animation classes: use utility classes from `globals.css` (`btn-hover-lift`, `card-hover-lift`, etc.). No page-load entrances; the admin sidebar collapses without animation
- No scroll-triggered animations on the landing; content must render without JS
- Navbar hidden on voucher routes - check pathname condition
