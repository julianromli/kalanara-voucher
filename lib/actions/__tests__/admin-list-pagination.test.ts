import { beforeEach, describe, expect, test, vi } from "vitest";
import { AdminPermission } from "@/lib/auth/admin-rbac";
import { ADMIN_ORDER_SELECT } from "@/lib/payment/order-shape";


const { requireAdminPermissionMock, getAdminClientMock } = vi.hoisted(() => ({
  requireAdminPermissionMock: vi.fn(),
  getAdminClientMock: vi.fn(),
}));

vi.mock("@/lib/auth/admin-rbac-server", () => ({
  requireAdminPermission: requireAdminPermissionMock,
  logAdminAudit: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  getAdminClient: getAdminClientMock,
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));

vi.mock("@/lib/payment/voucher-service", () => ({ createVoucherOnPaymentSuccess: vi.fn() }));
vi.mock("@/lib/payment/order-status-reads", () => ({ getOrderForStatusById: vi.fn() }));

function createQueryResult(data: unknown[] = [], count = 0) {
  const calls = {
    select: vi.fn(),
    order: vi.fn(),
    eq: vi.fn(),
    is: vi.fn(),
    not: vi.fn(),
    or: vi.fn(),
    range: vi.fn(),
  };
  const builder = {
    select: calls.select,
    order: calls.order,
    eq: calls.eq,
    is: calls.is,
    not: calls.not,
    or: calls.or,
    range: calls.range,
  };

  for (const method of [
    calls.select,
    calls.order,
    calls.eq,
    calls.is,
    calls.not,
    calls.or,
  ]) {
    method.mockReturnValue(builder);
  }
  calls.range.mockResolvedValue({ data, count, error: null });

  getAdminClientMock.mockReturnValue({
    from: vi.fn(() => builder),
  });

  return { ...calls, builder };
}

describe("paginated admin list actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdminPermissionMock.mockResolvedValue({
      userId: "admin-1",
      email: "admin@example.com",
      role: "SUPER_ADMIN",
    });
  });

  test("orders use the canonical exact-count RPC range with validated filters and service-aware search", async () => {
    const calls = createQueryResult([{ id: "order-26" }], 26);
    const rpc = vi.fn(() => calls.builder);
    getAdminClientMock.mockReturnValue({
      from: vi.fn(() => calls.builder),
      rpc,
    });
    const { getOrdersPage } = await import("@/lib/actions/orders");

    const result = await getOrdersPage({
      page: 2,
      query: "ayu%,(vip)",
      filter: "COMPLETED",
    });

    expect(requireAdminPermissionMock).toHaveBeenCalledWith(
      AdminPermission.ORDERS_VIEW,
    );
    expect(calls.select).toHaveBeenCalledWith(ADMIN_ORDER_SELECT);
    expect(calls.is).toHaveBeenCalledWith("archived_at", null);
    expect(calls.order).toHaveBeenNthCalledWith(1, "created_at", {
      ascending: false,
    });
    expect(calls.order).toHaveBeenNthCalledWith(2, "id", { ascending: false });
    expect(calls.eq).toHaveBeenCalledWith("payment_status", "COMPLETED");
    expect(rpc).toHaveBeenCalledWith(
      "search_admin_orders",
      { search_query: "ayu%,(vip)" },
      { count: "exact" },
    );
    expect(calls.or).not.toHaveBeenCalled();
    expect(calls.range).toHaveBeenCalledWith(25, 49);
    expect(result).toMatchObject({
      rows: [{ id: "order-26" }],
      page: 2,
      pageSize: 25,
      totalCount: 26,
      totalPages: 2,
    });
  });

  test("the ARCHIVED order filter lists only archived orders", async () => {
    const calls = createQueryResult([], 0);
    const { getOrdersPage } = await import("@/lib/actions/orders");

    await getOrdersPage({ page: 1, query: "", filter: "ARCHIVED" });

    expect(calls.select).toHaveBeenCalledWith(ADMIN_ORDER_SELECT, {
      count: "exact",
    });
    expect(calls.not).toHaveBeenCalledWith("archived_at", "is", null);
    expect(calls.is).not.toHaveBeenCalled();
    expect(calls.eq).not.toHaveBeenCalled();
  });

  test("voucher ACTIVE status is filtered in the database", async () => {
    const calls = createQueryResult([], 0);
    const { getVouchersPage } = await import("@/lib/actions/vouchers");

    await getVouchersPage({
      page: 1,
      query: "",
      filter: "ACTIVE",
    });

    expect(requireAdminPermissionMock).toHaveBeenCalledWith(
      AdminPermission.VOUCHERS_MANAGE,
    );
    expect(calls.select).toHaveBeenCalledWith(
      expect.not.stringContaining("*"),
      { count: "exact" },
    );
    expect(calls.is).toHaveBeenCalledWith("archived_at", null);
    expect(calls.eq).toHaveBeenCalledWith("status", "ACTIVE");
    expect(calls.range).toHaveBeenCalledWith(0, 24);
  });

  test("voucher search matches the snapshot service name", async () => {
    const calls = createQueryResult([], 0);
    const from = vi.fn(() => calls.builder);
    getAdminClientMock.mockReturnValue({ from });

    const { getVouchersPage } = await import("@/lib/actions/vouchers");
    await getVouchersPage({
      page: 1,
      query: "Hot_Stone%",
      filter: "ALL",
    });

    expect(from).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith("voucher_overview");
    expect(calls.or).toHaveBeenCalledWith(
      expect.stringContaining('service_name.ilike."%Hot\\_Stone\\%%"'),
    );
  });

  test("voucher summary comes from one counts RPC", async () => {
    const counts = { active: 31, redeemed: 17, expired: 9, voided: 2, archived: 4 };
    const rpc = vi.fn().mockResolvedValue({ data: [counts], error: null });
    getAdminClientMock.mockReturnValue({ rpc });

    const { getVoucherAdminSummary } = await import("@/lib/actions/vouchers");

    await expect(getVoucherAdminSummary()).resolves.toEqual(counts);
    expect(rpc).toHaveBeenCalledWith("get_voucher_status_counts");
  });

  test("reviews validate rating and return an empty clamped page without fallback", async () => {
    const calls = createQueryResult([], 0);
    const { getAdminReviewsPage } = await import("@/lib/actions/reviews");

    const result = await getAdminReviewsPage({
      page: 7,
      query: "",
      filter: "5",
    });

    expect(requireAdminPermissionMock).toHaveBeenCalledWith(
      AdminPermission.REVIEWS_MANAGE,
    );
    expect(calls.select).toHaveBeenCalledWith(
      "id, rating, comment, customer_name",
      { count: "exact" },
    );
    expect(calls.eq).toHaveBeenCalledWith("rating", 5);
    expect(calls.range).toHaveBeenCalledWith(150, 174);
    expect(result).toEqual({
      rows: [],
      page: 1,
      pageSize: 25,
      totalCount: 0,
      totalPages: 1,
    });
  });

  test("re-ranges to the last valid page when a mutation empties the requested page", async () => {
    const calls = createQueryResult();
    calls.range
      .mockResolvedValueOnce({ data: [], count: 26, error: null })
      .mockResolvedValueOnce({
        data: [{ id: "order-26" }],
        count: 26,
        error: null,
      });
    const { getOrdersPage } = await import("@/lib/actions/orders");

    const result = await getOrdersPage({
      page: 3,
      query: "",
      filter: "ALL",
    });

    expect(calls.range).toHaveBeenNthCalledWith(1, 50, 74);
    expect(calls.range).toHaveBeenNthCalledWith(2, 25, 49);
    expect(result).toMatchObject({
      rows: [{ id: "order-26" }],
      page: 2,
      totalCount: 26,
      totalPages: 2,
    });
  });
});
