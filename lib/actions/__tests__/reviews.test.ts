import { beforeEach, describe, expect, test, vi } from "vitest";
import { createFakeDb } from "@/lib/admin/__tests__/fake-db";

const revalidateTagMock = vi.fn();
const revalidatePathMock = vi.fn();
const getAdminClientMock = vi.fn();
const requireAdminPermissionMock = vi.fn();
const logAdminAuditMock = vi.fn();

vi.mock("next/cache", () => ({
  revalidateTag: revalidateTagMock,
  revalidatePath: revalidatePathMock,
}));

vi.mock("@/lib/supabase/admin", () => ({
  getAdminClient: getAdminClientMock,
}));

vi.mock("@/lib/auth/admin-rbac-server", () => ({
  requireAdminPermission: requireAdminPermissionMock,
  logAdminAudit: logAdminAuditMock,
}));

describe("review actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdminPermissionMock.mockResolvedValue({
      userId: "admin-1",
      email: "admin@kalanaraspa.com",
      role: "SUPER_ADMIN",
    });
  });

  const review = { rating: 5, comment: "Mantap", customer_name: "Ayu" };

  test("submits public reviews through the RPC and revalidates on success", async () => {
    const db = createFakeDb({ "rpc:submit_voucher_review": { data: { status: "ok" } } });
    getAdminClientMock.mockReturnValue(db);
    const { createPublicReview } = await import("@/lib/actions/reviews");

    await expect(createPublicReview("ksp-2026-abcdefgh", review)).resolves.toEqual({ success: true });
    expect(db.rpc).toHaveBeenCalledWith("submit_voucher_review", {
      p_code: "KSP-2026-ABCDEFGH",
      p_rating: 5,
      p_comment: "Mantap",
      p_customer_name: "Ayu",
    });
    expect(revalidateTagMock).toHaveBeenCalledWith("dashboard-stats", "max");
  });

  test.each([
    ["not_found", "Voucher tidak ditemukan."],
    ["not_redeemed", "Ulasan baru bisa ditulis setelah voucher dipakai."],
    ["already_reviewed", "Voucher ini sudah pernah diberi ulasan. Terima kasih!"],
    ["invalid", expect.stringContaining("Periksa lagi isian Anda")],
  ])("explains %s in Indonesian", async (status, error) => {
    getAdminClientMock.mockReturnValue(createFakeDb({ "rpc:submit_voucher_review": { data: { status } } }));
    const { createPublicReview } = await import("@/lib/actions/reviews");

    await expect(createPublicReview("KSP-2026-ABCDEFGH", review)).resolves.toEqual({ success: false, error });
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  test("rejects a malformed rating before the database", async () => {
    const { createPublicReview } = await import("@/lib/actions/reviews");
    await expect(createPublicReview("KSP-2026-ABCDEFGH", { ...review, rating: 2.5 })).resolves.toMatchObject({ success: false });
    expect(getAdminClientMock).not.toHaveBeenCalled();
  });

  test.each([
    [0, null, "not_redeemed"],
    [1, null, "open"],
    [1, { id: "review-1" }, "already_reviewed"],
  ])("preview with %i redeemed sessions and review %o is %s", async (redeemed, existing, eligibility) => {
    getAdminClientMock.mockReturnValue(
      createFakeDb({
        voucher_overview: { data: { id: "v1", service_name: "Nama Saat Beli", image_url: null, redeemed_session_count: redeemed } },
        reviews: { data: existing },
      }),
    );
    const { getPublicReviewVoucherByCode } = await import("@/lib/actions/reviews");

    await expect(getPublicReviewVoucherByCode("ksp-2026-abcdefgh")).resolves.toMatchObject({
      service: { name: "Nama Saat Beli" },
      eligibility,
    });
  });

  test("does not expose unrestricted review creation as a Server Action", async () => {
    const reviewActions = await import("@/lib/actions/reviews");

    expect(reviewActions).not.toHaveProperty("createReview");
  });

  test.each([
    ["no session", 401],
    ["normal user", 401],
    ["admin lacking permission", 403],
  ])(
    "rejects review deletion for %s before obtaining the service-role client",
    async (_scenario, status) => {
      requireAdminPermissionMock.mockRejectedValueOnce(
        Object.assign(new Error(status === 401 ? "Unauthorized" : "Forbidden"), {
          status,
        })
      );

      const { deleteReview } = await import("@/lib/actions/reviews");

      await expect(deleteReview("review-1")).rejects.toMatchObject({ status });
      expect(getAdminClientMock).not.toHaveBeenCalled();
    }
  );

  test("does not revalidate dashboard stats when public review creation fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    getAdminClientMock.mockReturnValue(createFakeDb({ "rpc:submit_voucher_review": { error: { message: "blocked" } } }));
    const { createPublicReview } = await import("@/lib/actions/reviews");

    await expect(createPublicReview("KSP-2026-ABCDEFGH", review)).resolves.toEqual({
      success: false,
      error: "Gagal mengirim review. Silakan coba lagi.",
    });
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  test("revalidates dashboard stats only after successful review deletion", async () => {
    const deleteEqMock = vi.fn().mockResolvedValue({ error: null });
    const deleteMock = vi.fn(() => ({ eq: deleteEqMock }));

    getAdminClientMock.mockReturnValue({
      from: vi.fn(() => ({ delete: deleteMock })),
    });

    const { deleteReview } = await import("@/lib/actions/reviews");

    await expect(deleteReview("review-1")).resolves.toBe(true);
    expect(revalidateTagMock).toHaveBeenCalledWith("dashboard-stats", "max");
    expect(revalidatePathMock).toHaveBeenCalledWith("/admin/reviews", "page");
  });

  test("does not revalidate dashboard stats when review deletion fails", async () => {
    const deleteEqMock = vi.fn().mockResolvedValue({ error: { message: "failed" } });
    const deleteMock = vi.fn(() => ({ eq: deleteEqMock }));

    getAdminClientMock.mockReturnValue({
      from: vi.fn(() => ({ delete: deleteMock })),
    });

    const { deleteReview } = await import("@/lib/actions/reviews");

    await expect(deleteReview("review-1")).resolves.toBe(false);
    expect(revalidateTagMock).not.toHaveBeenCalled();
    expect(revalidatePathMock).not.toHaveBeenCalled();
  });
});
