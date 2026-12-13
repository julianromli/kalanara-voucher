import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";

const appRoot = resolve(process.cwd(), "app");
const readLayout = (path: string) =>
  readFileSync(resolve(appRoot, path), "utf8");

describe("admin auth layout ownership", () => {
  test("keeps shared admin layout limited to theme ownership", () => {
    const layout = readLayout("admin/layout.tsx");

    expect(layout).toMatch(/<ThemeProvider\b/);
    expect(layout).not.toContain("AuthProvider");
    expect(layout).not.toContain("@/context/AuthContext");
  });

  test("redirects signed-in admins away from login on the server", () => {
    const layout = readLayout("admin/login/layout.tsx");

    expect(layout).not.toMatch(/^["']use client["']/m);
    expect(layout).not.toContain("AuthProvider");
    expect(layout).toMatch(/await\s+getCurrentAdminAccess\(\)/);
    expect(layout).toMatch(/redirect\(\s*["']\/admin\/dashboard["']\s*\)/);
  });

  test("signs in through a server action instead of the browser client", () => {
    const page = readLayout("admin/login/page.tsx");

    expect(page).toMatch(/useActionState\(\s*login\b/);
    expect(page).not.toContain("@/context/AuthContext");
    expect(page).not.toContain("@/lib/supabase/client");
  });

  test("retains one server-authorized provider for protected admin routes", () => {
    const layout = readLayout("admin/(protected)/layout.tsx");

    expect(layout).toMatch(
      /const\s+access\s*=\s*await\s+getCurrentAdminAccess\(\)\s*;?/
    );
    expect(layout).toMatch(
      /redirect\(\s*["']\/admin\/login\?error=unauthorized["']\s*\)\s*;?/
    );
    expect(layout.match(/<AuthProvider\s+user=\{user\}\s*>/g)).toHaveLength(1);
    expect(layout).toMatch(/<AdminShell\b[^>]*followUpCount=\{followUpCount\}/);
  });
});
