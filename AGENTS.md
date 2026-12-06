# Kalanara Spa Voucher Platform

## Project Snapshot
Next.js 16 App Router + Supabase spa voucher booking platform. Indonesian market (IDR currency).
Features: Public voucher catalog, checkout with WhatsApp/Email delivery, admin dashboard, QR redemption.
See sub-AGENTS.md files for detailed guidance per directory.

## Quick Commands
```bash
bun install          # Install dependencies
bun run dev          # Start dev server (localhost:3000)
bun run build        # Production build
bun run lint         # ESLint check
bunx tsc --noEmit    # TypeScript check (use this, NOT bun run build)
```

## Tech Stack
- **Framework**: Next.js 16 (App Router), React 19, TypeScript
- **Styling**: TailwindCSS 4, shadcn/ui components
- **Database**: Supabase (PostgreSQL + Auth)
- **State**: Zustand (client state), React Context (auth, toast)
- **Email**: Resend API
- **PDF**: jspdf + qrcode
- **Forms**: react-hook-form
- **Charts**: Recharts (admin dashboard)
- **Animations**: CSS keyframes + Intersection Observer (see `globals.css`)

## Universal Conventions

### Code Style
- Use TypeScript strict mode
- Prefer `const` over `let`, no `var`
- Use absolute imports with `@/` prefix
- File naming: `kebab-case.tsx` for components, `camelCase.ts` for utilities
- Indonesian language for user-facing text

### Component Patterns
- Use `"use client"` directive only when needed (hooks, events, browser APIs)
- Server Components by default
- Props interfaces named `{Component}Props`

### Animation Patterns
- Use CSS keyframes defined in `globals.css` (checkmarkPop, fadeOnly); no page-load entrances or staggers on any page
- No scroll-triggered entrances on the public landing: content must render fully without JS
- Easing: `var(--ease-out)` (`cubic-bezier(0.23, 1, 0.32, 1)`); UI motion stays at or under 300ms
- Durations come from the `:root` tokens in `globals.css`: `--duration-micro` 80ms, `--duration-quick` 150ms (hover, press, exits), `--duration-fast` 250ms (enters). In Tailwind classes use the matching numbers (`duration-150`, `duration-250`)
- Name the properties in every `transition`; never `transition-all`. Exits run quicker than enters
- Tooltips share one `TooltipProvider` (500ms first delay, instant siblings); the admin sidebar collapses without animation
- Hover effects: `btn-hover-lift`, `card-hover-lift`, `img-hover-zoom` (gated to hover-capable, fine pointers)
- Palette: brand green (`--primary`), near-black text, white text on green, white backgrounds. No gold accent on the public site. Light action = `btnLightClassName` in `lib/btn-light.ts` (white fill, green text, 1px border); don't repurpose `--accent`
- Always respect `prefers-reduced-motion`: keep fades, drop movement


### CSS on production
Custom classes in `app/globals.css` are fine to use. If production is missing rules that a local `next build` has, the CSS is stale, not dropped by Tailwind.

Next 16.3 turns `experimental.turbopackFileSystemCacheForBuild` on by default. Combined with Vercel restoring `.next/cache`, a production deploy once served the previous deploy's `globals.css`. That flag is set to `false` in `next.config.ts` — leave it off.

To confirm a deploy shipped the current CSS, bump `--css-build-sentinel` on `.css-build-sentinel` at the bottom of `app/globals.css`, then grep the live CSS on https://voucher.kalanaraspa.com for that number.

### Git & Commits
- Branch: `feature/`, `fix/`, `chore/` prefixes
- Commits: Conventional Commits format (`feat:`, `fix:`, `docs:`, `chore:`)
- Always run `bunx tsc --noEmit` before committing

## Security & Secrets
- NEVER commit `.env.local` or expose keys in client code
- Supabase keys: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (client-safe)
- Server-only: `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`
- Use `lib/supabase/server.ts` for server-side operations with service role

## JIT Index

### Directory Map
| Directory | Purpose | Details |
|-----------|---------|---------|
| `app/` | Pages & API routes | [app/AGENTS.md](app/AGENTS.md) |
| `lib/` | Utils, types, actions | [lib/AGENTS.md](lib/AGENTS.md) |
| `components/` | UI components | [components/AGENTS.md](components/AGENTS.md) |
| `context/` | React contexts | [context/AGENTS.md](context/AGENTS.md) |
| `hooks/` | Custom React hooks | [hooks/AGENTS.md](hooks/AGENTS.md) |

### Quick Find Commands
```bash
# Find component
rg -n "export.*function" components/

# Find server action
rg -n "use server" lib/actions/

# Find API route
rg -n "export async function (GET|POST)" app/api/

# Find type definition
rg -n "export (interface|type|enum)" lib/types.ts

# Find Supabase query
rg -n "supabase\.(from|rpc)" lib/

# Find hook
rg -n "export function use" hooks/

# Find context usage
rg -n "useContext|createContext" context/
```

## Environment Variables
```env
# Required (.env.local)
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
RESEND_API_KEY=
NEXT_PUBLIC_APP_URL=  # For email/WhatsApp links

# Scalev Payment Gateway
SCALEV_API_KEY=
SCALEV_API_BASE_URL=https://api.scalev.id/v2
SCALEV_STORE_UNIQUE_ID=
SCALEV_STORE_NAME=
SCALEV_PAYMENT_METHODS=
SCALEV_VA_BANKS=
SCALEV_PUBLIC_BASE_URL=https://app.scalev.id
SCALEV_WEBHOOK_SIGNING_SECRET=
```

## Payment Gateway Notes
- **Single provider**: Runtime checkout uses Scalev only
- **Webhook testing**: Use ngrok (`ngrok http 3000`) to expose localhost for webhook callbacks
- **Column naming**: Use generic `payment_*` columns, not vendor-specific names, for easier future migrations
- **Historical compatibility**: old Mayar-related columns and migrations may remain, but no active runtime path should reference Mayar
- **Files that change together** when switching payment gateways:
  - `lib/scalev/` modules
  - `app/api/scalev/` routes
  - `lib/actions/orders.ts` (order ID functions)
  - `lib/database.types.ts` (column types)
  - `app/checkout/[id]/page.tsx` (payment flow)
  - `.env.local` and `.env.example`

## Definition of Done
Before PR/commit:
1. `bunx tsc --noEmit` passes
2. `bun run lint` passes (warnings OK, no errors)
3. Manual test affected feature in browser
4. No console errors in dev tools

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
