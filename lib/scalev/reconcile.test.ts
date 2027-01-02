import { beforeEach, describe, expect, test, vi } from "vitest";

const {
  getOrderForStatusByIdMock,
  getOrderStatusDetailsWithItemsByIdMock,
  transitionOrderPaymentStateMock,
  createVoucherOnPaymentSuccessMock,
  checkScalevPaymentStatusMock,
  checkScalevSettlementStatusMock,
  getScalevOrderByPgReferenceMock,
  retrieveScalevOrderMock,
  buildPaymentSnapshotMock,
  buildPublicOrderStatusWithItemsMock,
} = vi.hoisted(() => ({
  getOrderForStatusByIdMock: vi.fn(),
  getOrderStatusDetailsWithItemsByIdMock: vi.fn(),
  transitionOrderPaymentStateMock: vi.fn(),
  createVoucherOnPaymentSuccessMock: vi.fn(),
  checkScalevPaymentStatusMock: vi.fn(),
  checkScalevSettlementStatusMock: vi.fn(),
  getScalevOrderByPgReferenceMock: vi.fn(),
  retrieveScalevOrderMock: vi.fn(),
  buildPaymentSnapshotMock: vi.fn(),
  buildPublicOrderStatusWithItemsMock: vi.fn(),
}));

vi.mock("@/lib/payment/order-status-reads", () => ({
  getOrderForStatusById: getOrderForStatusByIdMock,
  getOrderStatusDetailsWithItemsById: getOrderStatusDetailsWithItemsByIdMock,
}));

vi.mock("@/lib/payment/payment-state", () => ({
  transitionOrderPaymentState: transitionOrderPaymentStateMock,
}));

vi.mock("@/lib/payment/voucher-service", () => ({
  createVoucherOnPaymentSuccess: createVoucherOnPaymentSuccessMock,
}));

vi.mock("@/lib/scalev/client", () => ({
  checkScalevPaymentStatus: checkScalevPaymentStatusMock,
  checkScalevSettlementStatus: checkScalevSettlementStatusMock,
  getScalevOrderByPgReference: getScalevOrderByPgReferenceMock,
  retrieveScalevOrder: retrieveScalevOrderMock,
}));

vi.mock("@/lib/scalev/mappers", () => ({
  buildPaymentSnapshot: buildPaymentSnapshotMock,
  buildPublicOrderStatusWithItems: buildPublicOrderStatusWithItemsMock,
}));

vi.mock("@/lib/scalev/config", () => ({
  getScalevConfig: () => ({ storeUniqueId: "store-1" }),
}));

const VALID_SCALEV_ORDER = {
  id: 99,
  gross_revenue: "150000.00",
  store: { unique_id: "store-1" },
};

describe("reconcilePublicOrderStatusByInternalOrderId", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getOrderForStatusByIdMock.mockReset();
    transitionOrderPaymentStateMock.mockImplementation(
      async ({ targetStatus }: { targetStatus: string }) => ({
        accepted: true,
        changed: true,
        reason: "applied",
        previousStatus: "PENDING",
        currentStatus: targetStatus,
        stateVersion: 1,
      })
    );
    createVoucherOnPaymentSuccessMock.mockResolvedValue({ success: true, voucherCount: 1 });
    checkScalevPaymentStatusMock.mockResolvedValue(null);
    checkScalevSettlementStatusMock.mockResolvedValue(null);
    getScalevOrderByPgReferenceMock.mockResolvedValue(null);
    retrieveScalevOrderMock.mockResolvedValue(null);
    buildPublicOrderStatusWithItemsMock.mockReturnValue({ status: "completed", vouchers: [] });
  });

  const pendingOrder = {
    id: "order-1",
    payment_order_id: "KSP-123",
    payment_status: "PENDING",
    payment_provider: "scalev",
    total_amount: 150000,
    payment_link: "https://app.scalev.id/order/public/secret-token",
    payment_transaction_id: null,
    scalev_order_pk: "99",
    scalev_order_id: "scalev-1",
    scalev_pg_reference_id: "pg-1",
    scalev_payment_method: "qris",
    scalev_sub_payment_method: null,
    scalev_store_unique_id: "store-1",
    expired_at: null as string | null,
    voucher_id: null as string | null,
    order_items: [{ id: "item-1", voucher_id: null as string | null, vouchers: null as object | null }],
  };
  // The database issues vouchers inside the completing transition.
  const completedOrder = {
    ...pendingOrder,
    payment_status: "COMPLETED",
    voucher_id: "voucher-1",
    order_items: [{ id: "item-1", voucher_id: "voucher-1", vouchers: { id: "voucher-1" } }],
  };
  const paidSnapshot = {
    normalizedStatus: "COMPLETED",
    providerEventAt: "2026-09-14T11:58:00.000Z",
    pgReferenceId: "pg-1",
    paymentMethod: "qris",
    subPaymentMethod: null,
    paymentLink: "https://app.scalev.id/order/public/secret-token",
    orderPk: "99",
    orderId: "scalev-1",
    rawStatus: "paid",
    rawPaymentStatus: "paid",
    paymentInstructions: undefined,
  };

  function arrange(before: object, after: object = before) {
    getOrderForStatusByIdMock.mockResolvedValueOnce(before).mockResolvedValue(after);
    getOrderStatusDetailsWithItemsByIdMock.mockResolvedValue(after);
    buildPaymentSnapshotMock.mockReturnValue(paidSnapshot);
    retrieveScalevOrderMock.mockResolvedValue(VALID_SCALEV_ORDER);
  }

  async function reconcile() {
    const { reconcilePublicOrderStatusByInternalOrderId } = await import("@/lib/scalev/reconcile");
    return reconcilePublicOrderStatusByInternalOrderId("order-1");
  }

  test("returns null for an unknown order", async () => {
    getOrderForStatusByIdMock.mockResolvedValue(null);
    await expect(reconcile()).resolves.toBeNull();
  });

  test("fulfills a complimentary order without calling Scalev", async () => {
    arrange({ ...completedOrder, payment_provider: "complimentary" });
    buildPublicOrderStatusWithItemsMock.mockReturnValue({ status: "completed" });

    await expect(reconcile()).resolves.toEqual({ status: "completed" });
    expect(createVoucherOnPaymentSuccessMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: "order-1" })
    );
    expect(checkScalevPaymentStatusMock).not.toHaveBeenCalled();
  });

  test("re-enters delivery for completed linked vouchers without re-checking Scalev", async () => {
    arrange(completedOrder);
    buildPublicOrderStatusWithItemsMock.mockReturnValue({
      status: "completed",
      vouchers: [{ voucherCode: "KSPV-001" }],
    });

    await expect(reconcile()).resolves.toEqual({
      status: "completed",
      vouchers: [{ voucherCode: "KSPV-001" }],
    });
    expect(checkScalevPaymentStatusMock).not.toHaveBeenCalled();
    expect(createVoucherOnPaymentSuccessMock).toHaveBeenCalledWith(completedOrder);
  });

  test("reloads public status after completing a partially fulfilled order", async () => {
    const partialOrder = {
      ...completedOrder,
      order_items: [...completedOrder.order_items, { id: "item-2", vouchers: null }],
    };
    arrange(partialOrder, completedOrder);

    await reconcile();

    expect(createVoucherOnPaymentSuccessMock).toHaveBeenCalledOnce();
    expect(buildPublicOrderStatusWithItemsMock).toHaveBeenCalledWith(completedOrder, undefined);
    expect(checkScalevPaymentStatusMock).not.toHaveBeenCalled();
  });

  test("delivers after Scalev reconciliation completes an order, although its vouchers already exist", async () => {
    arrange(pendingOrder, completedOrder);
    buildPublicOrderStatusWithItemsMock.mockReturnValue({
      status: "completed",
      vouchers: [{ voucherCode: "KSPV-001" }],
    });

    const result = await reconcile();

    expect(transitionOrderPaymentStateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: "order-1",
        targetStatus: "COMPLETED",
        provider: "scalev",
        providerEventAt: "2026-09-14T11:58:00.000Z",
        providerEventAtIsFallback: false,
        gatewayUpdate: expect.objectContaining({
          transactionTime: "2026-09-14T11:58:00.000Z",
          paymentLink: "https://app.scalev.id/order/public/secret-token",
          scalevLastCheckedAt: expect.any(String),
        }),
      })
    );
    expect(createVoucherOnPaymentSuccessMock).toHaveBeenCalledWith(completedOrder);
    expect(result).toEqual({
      status: "completed",
      vouchers: [{ voucherCode: "KSPV-001" }],
    });
  });

  test("completes and delivers a late payment on an expired order", async () => {
    arrange({ ...pendingOrder, payment_status: "FAILED", expired_at: "2026-09-13T00:00:00.000Z" }, completedOrder);
    transitionOrderPaymentStateMock.mockResolvedValue({
      accepted: true,
      changed: true,
      reason: "applied",
      previousStatus: "FAILED",
      currentStatus: "COMPLETED",
      stateVersion: 3,
    });

    await reconcile();

    expect(transitionOrderPaymentStateMock).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: "order-1", targetStatus: "COMPLETED" })
    );
    expect(createVoucherOnPaymentSuccessMock).toHaveBeenCalledWith(completedOrder);
  });

  test("records a failed payment without delivering", async () => {
    const failedOrder = { ...pendingOrder, payment_status: "FAILED" };
    arrange(pendingOrder, failedOrder);
    buildPaymentSnapshotMock.mockReturnValue({ ...paidSnapshot, normalizedStatus: "FAILED" });

    await reconcile();

    expect(transitionOrderPaymentStateMock).toHaveBeenCalledWith(
      expect.objectContaining({ targetStatus: "FAILED" })
    );
    expect(createVoucherOnPaymentSuccessMock).not.toHaveBeenCalled();
    expect(buildPublicOrderStatusWithItemsMock).toHaveBeenCalledWith(failedOrder, undefined);
  });

  test.each([
    "not_found",
    "missing_provider_event_at",
    "version_conflict",
    "stale_provider_event",
    "transition_rejected",
    "database_error",
  ] as const)("stops downstream work when transition returns %s", async (reason) => {
    arrange(pendingOrder);
    transitionOrderPaymentStateMock.mockResolvedValue({
      accepted: false,
      changed: false,
      reason,
    });
    buildPublicOrderStatusWithItemsMock.mockReturnValue({
      status: "pending",
      vouchers: [],
    });

    await expect(reconcile()).resolves.toEqual({ status: "pending", vouchers: [] });
    expect(createVoucherOnPaymentSuccessMock).not.toHaveBeenCalled();
  });

  test("accepted idempotent completion may retry fulfillment from a re-fetched order", async () => {
    arrange({ ...pendingOrder, payment_status: "COMPLETED" }, completedOrder);
    transitionOrderPaymentStateMock.mockResolvedValue({
      accepted: true,
      changed: false,
      reason: "idempotent",
      previousStatus: "COMPLETED",
      currentStatus: "COMPLETED",
      stateVersion: 8,
    });

    await reconcile();

    expect(createVoucherOnPaymentSuccessMock).toHaveBeenCalledWith(completedOrder);
  });

  test("preserves a payment link discovered during pg-reference lookup", async () => {
    arrange({ ...pendingOrder, scalev_order_pk: null, payment_link: null });
    getScalevOrderByPgReferenceMock.mockResolvedValue({
      id: 99,
      payment_link: "https://app.scalev.id/pay/discovered",
    });
    buildPaymentSnapshotMock
      .mockReturnValueOnce({
        normalizedStatus: "PENDING",
        paymentLink: "https://app.scalev.id/pay/discovered",
      })
      .mockReturnValueOnce({
        normalizedStatus: "PENDING",
        providerEventAt: "2026-09-14T11:58:00.000Z",
        paymentLink: null,
      });

    await reconcile();

    expect(transitionOrderPaymentStateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        gatewayUpdate: expect.objectContaining({
          paymentLink: "https://app.scalev.id/pay/discovered",
        }),
      })
    );
  });

  describe("paid verification before completion", () => {
    function arrangePaidPoll() {
      const localOrder = {
        id: "order-1",
        payment_order_id: "KSP-123",
        payment_status: "PENDING",
        total_amount: 150000,
        scalev_store_unique_id: "store-1",
        customer_email: "buyer@example.com",
        customer_phone: "6281234567890",
        payment_provider: "scalev",
        scalev_order_pk: 99,
        scalev_pg_reference_id: "pg-1",
        order_items: [{ id: "item-1", vouchers: null }],
      };
      let reads = 0;
      // The second read happens after the paid transition.
      getOrderForStatusByIdMock.mockImplementation(async () =>
        reads++ === 0 ? localOrder : { ...localOrder, payment_status: "COMPLETED" }
      );
      getOrderStatusDetailsWithItemsByIdMock.mockResolvedValue({
        order_items: [{ id: "item-1", voucher_id: null }],
      });
      checkScalevPaymentStatusMock.mockResolvedValue({ id: 99, payment_status: "paid" });
      buildPaymentSnapshotMock.mockReturnValue({
        normalizedStatus: "COMPLETED",
        providerEventAt: "2026-09-14T11:58:00.000Z",
        orderPk: 99,
        rawStatus: "paid",
        rawPaymentStatus: "paid",
      });
      buildPublicOrderStatusWithItemsMock.mockReturnValue({
        status: "pending",
        vouchers: [],
      });
    }

    async function pollWithScalevOrder(scalevOrder: unknown) {
      const { reconcilePublicOrderStatusByInternalOrderId } = await import(
        "@/lib/scalev/reconcile"
      );
      arrangePaidPoll();
      if (scalevOrder instanceof Error) {
        retrieveScalevOrderMock.mockRejectedValue(scalevOrder);
      } else {
        retrieveScalevOrderMock.mockResolvedValue(scalevOrder);
      }
      return reconcilePublicOrderStatusByInternalOrderId("order-1");
    }

    test.each([
      ["paid amount below the stored total", { gross_revenue: "149999.00", store: { unique_id: "store-1" } }],
      ["another store", { gross_revenue: "150000.00", store: { unique_id: "store-evil" } }],
    ])("rejects completion when Scalev reports %s", async (_label, scalevOrder) => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      const result = await pollWithScalevOrder(scalevOrder);

      expect(result).toEqual({ status: "pending", vouchers: [] });
      expect(transitionOrderPaymentStateMock).not.toHaveBeenCalled();
      expect(createVoucherOnPaymentSuccessMock).not.toHaveBeenCalled();
      const logged = JSON.stringify(errorSpy.mock.calls);
      expect(logged).toContain("payment_verification_rejected");
      expect(logged).not.toContain("buyer@example.com");
      expect(logged).not.toContain("6281234567890");
      errorSpy.mockRestore();
    });

    test.each([
      ["is unreachable", new Error("network down")],
      ["returns nothing", null],
      ["omits amount and store", { id: 99, payment_status: "paid" }],
      ["omits the store", { gross_revenue: "150000.00" }],
      ["returns an unparsable amount", { gross_revenue: "abc", store: { unique_id: "store-1" } }],
    ])(
      "keeps the order pending for a later poll when Scalev %s",
      async (_label, scalevOrder) => {
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

        const result = await pollWithScalevOrder(scalevOrder);

        expect(result).toEqual({ status: "pending", vouchers: [] });
        expect(transitionOrderPaymentStateMock).not.toHaveBeenCalled();
        expect(createVoucherOnPaymentSuccessMock).not.toHaveBeenCalled();
        expect(JSON.stringify(warnSpy.mock.calls)).toContain(
          "payment_verification_incomplete"
        );
        warnSpy.mockRestore();
      }
    );

    test("completes and fulfills when buyer-paid fees put the amount above the total", async () => {
      const result = await pollWithScalevOrder({
        gross_revenue: "154500.00",
        store: { unique_id: "store-1" },
      });

      expect(result).toBeTruthy();
      expect(retrieveScalevOrderMock).toHaveBeenCalledWith("99");
      expect(transitionOrderPaymentStateMock).toHaveBeenCalledWith(
        expect.objectContaining({ targetStatus: "COMPLETED" })
      );
      expect(createVoucherOnPaymentSuccessMock).toHaveBeenCalled();
    });
  });
});
