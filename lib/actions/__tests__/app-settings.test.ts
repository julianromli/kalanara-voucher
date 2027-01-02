import { beforeEach, describe, expect, test, vi } from "vitest";
import { createFakeDb } from "@/lib/admin/__tests__/fake-db";
import { AdminPermission } from "@/lib/auth/admin-rbac";

const mocks = vi.hoisted(() => ({
  requireAdminPermission: vi.fn(),
  logAdminAudit: vi.fn(),
  revalidatePath: vi.fn(),
  getAdminClient: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/auth/admin-rbac-server", () => ({
  requireAdminPermission: mocks.requireAdminPermission,
  logAdminAudit: mocks.logAdminAudit,
}));
vi.mock("@/lib/supabase/admin", () => ({ getAdminClient: mocks.getAdminClient }));

import { getAppSettings, updateAppSettings } from "@/lib/actions/app-settings";

let db: ReturnType<typeof createFakeDb>;
const settings = { pendingOrderExpiryHours: 24, memberMinAgeYears: 15 };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  db = createFakeDb({ app_settings: { data: { pending_order_expiry_hours: 24, member_min_age_years: 15 } } });
  mocks.getAdminClient.mockReturnValue(db);
  mocks.requireAdminPermission.mockResolvedValue({ userId: "admin-1", role: "SUPER_ADMIN" });
});

describe("app settings actions", () => {
  test("reads and writes the single settings row", async () => {
    await expect(getAppSettings()).resolves.toEqual(settings);
    await expect(updateAppSettings(settings)).resolves.toMatchObject({ success: true });
    expect(mocks.requireAdminPermission).toHaveBeenCalledWith(AdminPermission.SETTINGS_MANAGE_SENSITIVE);
    expect(db.queries[1].calls.slice(0, 2)).toEqual([
      ["update", { pending_order_expiry_hours: 24, member_min_age_years: 15, updated_at: expect.any(String) }],
      ["eq", "id", true],
    ]);
    expect(mocks.logAdminAudit).toHaveBeenCalled();
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/settings", "page");
  });

  test.each([
    { pendingOrderExpiryHours: 0 },
    { pendingOrderExpiryHours: 721 },
    { memberMinAgeYears: -1 },
    { memberMinAgeYears: 22 },
    { memberMinAgeYears: 12.5 },
  ])("rejects %o", async (override) => {
    await expect(updateAppSettings({ ...settings, ...override })).resolves.toMatchObject({ success: false });
    expect(mocks.getAdminClient).not.toHaveBeenCalled();
  });

  test("requires the sensitive settings permission", async () => {
    mocks.requireAdminPermission.mockRejectedValue(new Error("Forbidden"));
    await expect(getAppSettings()).rejects.toThrow("Forbidden");
    await expect(updateAppSettings(settings)).rejects.toThrow("Forbidden");
    expect(mocks.getAdminClient).not.toHaveBeenCalled();
  });

  test("reports a failed save", async () => {
    db.results.app_settings = { data: null };
    await expect(updateAppSettings(settings)).resolves.toEqual({ success: false, message: "Gagal menyimpan pengaturan." });
    expect(mocks.logAdminAudit).not.toHaveBeenCalled();
  });
});
