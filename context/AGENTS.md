# Context Directory

## Purpose
Client-side React contexts. Only two exist; there is no global store context.

## Structure
```
context/
├── AuthContext.tsx    # Server-resolved admin user + permissions for client components
└── ToastContext.tsx   # Toast notification system
```

## Providers

### AuthContext (`AuthContext.tsx`)
Mounted once, by `app/admin/(protected)/layout.tsx`, with the admin the server
already resolved (`getCurrentAdminAccess`). It never queries Supabase from the
browser and has no loading state.

```tsx
import { useAuth } from "@/context/AuthContext";

const { user, isAuthenticated, hasPermission, logout } = useAuth();
```

| Export | Type | Description |
|--------|------|-------------|
| `user` | `User \| null` | Admin with id, email, name, role |
| `isAuthenticated` | `boolean` | True when the user has an admin role |
| `hasPermission(permission)` | `boolean` | Role check via `lib/auth/admin-rbac.ts` |
| `logout()` | `Promise<void>` | Server action: signs out, redirects to `/admin/login` |

**Roles**: `SUPER_ADMIN`, `MANAGER`, `STAFF` (legacy `ADMIN` is normalized to `MANAGER`).

Login is not part of the context: `app/admin/login/page.tsx` posts to the
`login` server action in `lib/actions/auth.ts` with `useActionState`. That
action rejects (and signs out) accounts without an admin role.
`app/admin/login/layout.tsx` redirects signed-in admins to the dashboard on the
server.

### ToastContext (`ToastContext.tsx`)
```tsx
import { useToast } from "@/context/ToastContext";

const { showToast } = useToast();
showToast("Berhasil disimpan.", "success");
showToast("Gagal menyimpan.", "error");
```

**Toast Types**: `success`, `error`, `warning`, `info`

## Patterns

### Protecting admin pages
Do it on the server, never with a client redirect:
1. `middleware.ts` sends signed-out visitors to `/admin/login`.
2. `app/admin/(protected)/layout.tsx` redirects when `getCurrentAdminAccess()` is null.
3. Each page calls `requireAdminRouteAccess("/admin/<route>")`.

Client components must not add `useEffect(() => router.push("/admin/login"))`
guards or `return null` while "loading".

### Role-based UI
```tsx
const { hasPermission } = useAuth();

if (hasPermission(AdminPermission.USERS_MANAGE)) {
  // render the control
}
```
Prefer passing booleans from the server page (`hasPermissionForRole(access.role, ...)`)
when the page already has `access`. Server actions still enforce permissions with
`requireAdminPermission`.

## JIT Index
```bash
# Find context usage
rg -n "useAuth|useToast" app/ components/

# Find provider definition
rg -n "createContext|Provider" context/
```

## Common Gotchas
- `useAuth` only works below the protected admin layout; the login page has no provider.
- A role change or sign-out elsewhere takes effect on the next server render, not live.
- Toast auto-dismisses after 3 seconds.
