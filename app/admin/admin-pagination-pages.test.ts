import type { ReactElement } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const {
  getOrdersPageMock,
  getVouchersPageMock,
  getVoucherAdminSummaryMock,
  getAdminReviewsPageMock,
  requireAdminRouteAccessMock,
} = vi.hoisted(() => ({
  getOrdersPageMock: vi.fn(),
  getVouchersPageMock: vi.fn(),
  getVoucherAdminSummaryMock: vi.fn(),
  getAdminReviewsPageMock: vi.fn(),
  requireAdminRouteAccessMock: vi.fn(),
}));

vi.mock("@/components/admin/purchases-client", () => ({
  PurchasesClient: vi.fn(),
}));
vi.mock("@/components/admin/vouchers-client", () => ({
  VouchersClient: vi.fn(),
}));
vi.mock("@/components/admin/reviews-client", () => ({
  ReviewsClient: vi.fn(),
}));
vi.mock("@/lib/actions/orders", () => ({
  getOrdersPage: getOrdersPageMock,
}));
vi.mock("@/lib/actions/vouchers", () => ({
  getVouchersPage: getVouchersPageMock,
  getVoucherAdminSummary: getVoucherAdminSummaryMock,
}));
vi.mock("@/lib/actions/reviews", () => ({
  getAdminReviewsPage: getAdminReviewsPageMock,
}));
vi.mock("@/lib/auth/admin-rbac-server", () => ({
  requireAdminRouteAccess: requireAdminRouteAccessMock,
}));

const emptyPage = {
  rows: [],
  page: 1,
  pageSize: 25,
  totalCount: 0,
  totalPages: 1,
};

describe("paginated admin page wiring", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdminRouteAccessMock.mockResolvedValue({ role: "SUPER_ADMIN" });
    getOrdersPageMock.mockResolvedValue(emptyPage);
    getVouchersPageMock.mockResolvedValue(emptyPage);
    getVoucherAdminSummaryMock.mockResolvedValue({
      active: 3,
      redeemed: 2,
      expired: 1,
    });
    getAdminReviewsPageMock.mockResolvedValue(emptyPage);
  });

  test("passes the purchases action results to the client", async () => {
    const { default: AdminPurchasesPage } = await import(
      "@/app/admin/(protected)/purchases/page"
    );
    const result = (await AdminPurchasesPage({
      searchParams: Promise.resolve({
        page: ["2", "9"],
        query: ["ayu", "ignored"],
        status: ["completed", "PENDING"],
      }),
    })) as ReactElement<Record<string, unknown>>;

    expect(requireAdminRouteAccessMock).toHaveBeenCalledOnce();
    expect(requireAdminRouteAccessMock).toHaveBeenCalledWith("/admin/purchases");
    expect(getOrdersPageMock).toHaveBeenCalledWith({
      page: 2,
      query: "ayu",
      filter: "COMPLETED",
    });
    expect(result.props).toMatchObject({
      initialPage: emptyPage,
      canDeletePurchases: true,
    });
    expect(result.props).not.toHaveProperty("initialQuery");
    expect(result.props).not.toHaveProperty("initialFilter");
  });

  test.each(["ARCHIVED", "PENDING"])("accepts the %s purchases filter", async (status) => {
    requireAdminRouteAccessMock.mockResolvedValue({ role: "MANAGER" });
    const { default: AdminPurchasesPage } = await import(
      "@/app/admin/(protected)/purchases/page"
    );
    const result = (await AdminPurchasesPage({
      searchParams: Promise.resolve({ status }),
    })) as ReactElement<Record<string, unknown>>;

    expect(getOrdersPageMock).toHaveBeenCalledWith({ page: 1, query: "", filter: status });
    expect(result.props).toMatchObject({ canDeletePurchases: false });
  });

  test.each(["VOIDED", "ARCHIVED"])("accepts the %s voucher filter", async (status) => {
    const { default: AdminVouchersPage } = await import(
      "@/app/admin/(protected)/vouchers/page"
    );
    await AdminVouchersPage({ searchParams: Promise.resolve({ status }) });
    expect(getVouchersPageMock).toHaveBeenCalledWith({ page: 1, query: "", filter: status });
  });

  test("passes voucher page and global summary action results to the client", async () => {
    const { default: AdminVouchersPage } = await import(
      "@/app/admin/(protected)/vouchers/page"
    );
    const result = (await AdminVouchersPage({
      searchParams: Promise.resolve({
        page: "3",
        query: "ayu",
        status: "ACTIVE",
      }),
    })) as ReactElement<Record<string, unknown>>;

    expect(requireAdminRouteAccessMock).toHaveBeenCalledOnce();
    expect(requireAdminRouteAccessMock).toHaveBeenCalledWith("/admin/vouchers");
    expect(getVouchersPageMock).toHaveBeenCalledWith({
      page: 3,
      query: "ayu",
      filter: "ACTIVE",
    });
    expect(result.props).toMatchObject({
      initialPage: emptyPage,
      initialSummary: { active: 3, redeemed: 2, expired: 1 },
    });
    expect(result.props).not.toHaveProperty("initialFilter");
  });

  test("passes the review action result to the client", async () => {
    const { default: AdminReviewsPage } = await import(
      "@/app/admin/(protected)/reviews/page"
    );
    const result = (await AdminReviewsPage({
      searchParams: Promise.resolve({
        page: "2",
        query: "ramah",
        rating: "5",
      }),
    })) as ReactElement<Record<string, unknown>>;

    expect(requireAdminRouteAccessMock).toHaveBeenCalledOnce();
    expect(requireAdminRouteAccessMock).toHaveBeenCalledWith("/admin/reviews");
    expect(getAdminReviewsPageMock).toHaveBeenCalledWith({
      page: 2,
      query: "ramah",
      filter: "5",
    });
    expect(result.props).toMatchObject({ initialPage: emptyPage });
    expect(result.props).not.toHaveProperty("initialFilter");
  });
});
