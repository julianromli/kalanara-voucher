/**
 * Cookie written by components/ui/sidebar.tsx when the sidebar is toggled.
 * Kept outside that "use client" module so server layouts can read the value
 * (a constant imported from a client module is only a client reference).
 */
export const SIDEBAR_COOKIE_NAME = "sidebar_state";

export function parseSidebarOpenCookie(value: string | undefined): boolean {
  return value !== "false";
}
