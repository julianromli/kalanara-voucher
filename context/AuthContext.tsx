'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { logout as logoutAction } from '@/lib/actions/auth';
import {
  type AdminPermission,
  type CanonicalAdminRole,
  hasPermissionForRole,
} from '@/lib/auth/admin-rbac';

// ============================================================================
// Types
// ============================================================================

export interface User {
  id: string;
  email: string;
  name: string;
  role: CanonicalAdminRole | null;
}

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  hasPermission: (permission: AdminPermission) => boolean;
  /** Server action: signs out and redirects to /admin/login. */
  logout: () => Promise<void>;
}

interface AuthProviderProps {
  children: ReactNode;
  /** Admin resolved on the server by the protected admin layout. */
  user: User | null;
}

// ============================================================================
// Context
// ============================================================================

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/**
 * Exposes the server-resolved admin to client components.
 *
 * Authentication and authorization happen on the server (middleware, the
 * protected admin layout and `requireAdminRouteAccess` per page), so this
 * provider never re-queries Supabase from the browser. A role change or sign
 * out takes effect on the next server render.
 */
export function AuthProvider({ children, user }: AuthProviderProps) {
  const value = useMemo<AuthContextType>(
    () => ({
      user,
      isAuthenticated: user?.role != null,
      hasPermission: (permission) => hasPermissionForRole(user?.role, permission),
      logout: logoutAction,
    }),
    [user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// ============================================================================
// Hook
// ============================================================================

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
