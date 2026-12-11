import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, test, vi } from "vitest";

const {
  getOrderItemsByOrderIdMock,
  getOrderByScalevOrderIdMock,
  getOrderByScalevOrderPkMock,
  getOrderByScalevPgReferenceIdMock,
  getOrderForStatusByIdMock,
  transitionOrderPaymentStateMock,
  markDiscountRedemptionSucceededMock,
  markDiscountRedemptionVoidMock,
  createScalevWebhookEventMock,
  updateScalevWebhookEventMock,
  createVoucherOnPaymentSuccessMock,
  retrieveScalevOrderMock,
  sendMetaPurchaseEventMock,
} = vi.hoisted(() => ({
  getOrderItemsByOrderIdMock: vi.fn(),
  getOrderByScalevOrderIdMock: vi.fn(),
  getOrderByScalevOrderPkMock: vi.fn(),
  getOrderByScalevPgReferenceIdMock: vi.fn(),
  getOrderForStatusByIdMock: vi.fn(),
  transitionOrderPaymentStateMock: vi.fn(),
  markDiscountRedemptionSucceededMock: vi.fn(),
  markDiscountRedemptionVoidMock: vi.fn(),
  createScalevWebhookEventMock: vi.fn(),
  updateScalevWebhookEventMock: vi.fn(),
  createVoucherOnPaymentSuccessMock: vi.fn(),
  retrieveScalevOrderMock: vi.fn(),
  sendMetaPurchaseEventMock: vi.fn(),
}));

vi.mock("@/lib/meta/conversions-api", () => ({
  sendMetaPurchaseEvent: sendMetaPurchaseEventMock,
}));

vi.mock("@/lib/scalev/client", () => ({
  retrieveScalevOrder: retrieveScalevOrderMock,
}));

vi.mock("@/lib/actions/orders", () => ({
  getOrderItemsByOrderId: getOrderItemsByOrderIdMock,
  getOrderByScalevOrderId: getOrderByScalevOrderIdMock,
  getOrderByScalevOrderPk: getOrderByScalevOrderPkMock,
  getOrderByScalevPgReferenceId: getOrderByScalevPgReferenceIdMock,
}));

vi.mock("@/lib/payment/order-status-reads", () => ({
  getOrderForStatusById: getOrderForStatusByIdMock,
}));

vi.mock("@/lib/payment/payment-state", () => ({
  transitionOrderPaymentState: transitionOrderPaymentStateMock,
}));

vi.mock("@/lib/scalev/webhook-events", () => ({
  createScalevWebhookEvent: createScalevWebhookEventMock,
  updateScalevWebhookEvent: updateScalevWebhookEventMock,
}));

vi.mock("@/lib/discounts/service", () => ({
  markDiscountRedemptionSucceeded: markDiscountRedemptionSucceededMock,
  markDiscountRedemptionVoid: markDiscountRedemptionVoidMock,
}));

vi.mock("@/lib/payment/voucher-service", () => ({
  createVoucherOnPaymentSuccess: createVoucherOnPaymentSuccessMock,
}));

vi.mock("@/lib/scalev/config", () => ({
  getScalevConfig: () => ({
    webhookSigningSecret: "super-secret",
  }),
}));

function signPayload(body: string) {
  return createHmac("sha256", "super-secret").update(body, "utf8").digest("base64");
}

describe("POST /api/scalev/webhook", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createScalevWebhookEventMock.mockResolvedValue({ id: "event-1" });
    updateScalevWebhookEventMock.mockResolvedValue(true);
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
    markDiscountRedemptionSucceededMock.mockResolvedValue(true);
    markDiscountRedemptionVoidMock.mockResolvedValue(true);
    createVoucherOnPaymentSuccessMock.mockResolvedValue({ success: true, voucherCount: 1 });
    getOrderByScalevOrderPkMock.mockResolvedValue({
      id: "order-1",
      payment_order_id: "KSP-123",
      payment_transaction_id: null,
      payment_provider: "scalev",
      payment_status: "PENDING",
      scalev_payment_method: "qris",
      scalev_sub_payment_method: null,
      scalev_store_unique_id: "store-1",
      scalev_order_pk: "01a0a3c9-8c50-7bd7-9086-9a33c5bcc8e6",
      total_amount: 150000,
      scalev_raw_status: "pending",
      scalev_raw_payment_status: "pending",
    });
    getOrderByScalevPgReferenceIdMock.mockResolvedValue(null);
    getOrderByScalevOrderIdMock.mockResolvedValue(null);
    getOrderForStatusByIdMock.mockResolvedValue({
      id: "order-1",
      payment_order_id: "KSP-123",
      payment_provider: "scalev",
      payment_status: "COMPLETED",
    });
    getOrderItemsByOrderIdMock.mockResolvedValue([]);
    retrieveScalevOrderMock.mockResolvedValue({
      id: "01a0a3c9-8c50-7bd7-9086-9a33c5bcc8e6",
      payment_status: "paid",
      gross_revenue: "150000.00",
      store: { unique_id: "store-1" },
    });
  });

  test("rejects invalid webhook signatures", async () => {
    const { POST } = await import("@/app/api/scalev/webhook/route");

    const response = await POST(
      new Request("http://localhost/api/scalev/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Scalev-Hmac-Sha256": "invalid-signature",
        },
        body: JSON.stringify({ event: "order.payment_status_changed", data: {} }),
      }) as never
    );

    expect(response.status).toBe(401);
    expect(createVoucherOnPaymentSuccessMock).not.toHaveBeenCalled();
    expect(createScalevWebhookEventMock).toHaveBeenCalled();
  });

  test("fulfills vouchers for a newly completed payment", async () => {
    const { POST } = await import("@/app/api/scalev/webhook/route");
    const payload = JSON.stringify({
      event: "order.payment_status_changed",
      data: {
        id: "01a0a3c9-8c50-7bd7-9086-9a33c5bcc8e6",
        order_id: "scalev-1",
        pg_reference_id: "pg-1",
        payment_status: "paid",
        payment_method: "qris",
      },
    });

    const response = await POST(
      new Request("http://localhost/api/scalev/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Scalev-Hmac-Sha256": signPayload(payload),
        },
        body: payload,
      }) as never
    );

    expect(response.status).toBe(200);
    expect(getOrderByScalevOrderPkMock).toHaveBeenCalledWith(
      "01a0a3c9-8c50-7bd7-9086-9a33c5bcc8e6"
    );
    expect(createScalevWebhookEventMock).toHaveBeenCalledWith(
      expect.objectContaining({
        scalev_order_pk: "01a0a3c9-8c50-7bd7-9086-9a33c5bcc8e6",
      })
    );
    expect(transitionOrderPaymentStateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: "order-1",
        targetStatus: "COMPLETED",
        provider: "scalev",
        providerEventAt: expect.any(String),
      })
    );
    expect(createVoucherOnPaymentSuccessMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "order-1",
        payment_status: "COMPLETED",
      })
    );
    expect(markDiscountRedemptionSucceededMock).toHaveBeenCalledWith("order-1");
    expect(sendMetaPurchaseEventMock).toHaveBeenCalledTimes(1);
    expect(sendMetaPurchaseEventMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: "order-1", payment_status: "COMPLETED" })
    );
  });

  test("re-enters delivery when vouchers exist so retryable channels can be claimed", async () => {
    const { POST } = await import("@/app/api/scalev/webhook/route");
    const payload = JSON.stringify({
      event: "order.payment_status_changed",
      data: {
        id: 99,
        pg_reference_id: "pg-1",
        payment_status: "paid",
        payment_method: "qris",
      },
    });

    getOrderItemsByOrderIdMock.mockResolvedValue([
      {
        id: "item-1",
        voucher_id: "voucher-1",
        vouchers: { id: "voucher-1" },
      },
    ]);

    const response = await POST(
      new Request("http://localhost/api/scalev/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Scalev-Hmac-Sha256": signPayload(payload),
        },
        body: payload,
      }) as never
    );

    expect(response.status).toBe(200);
    expect(createVoucherOnPaymentSuccessMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: "order-1" })
    );
    expect(updateScalevWebhookEventMock).toHaveBeenCalledWith(
      "event-1",
      expect.objectContaining({
        processing_message: "Webhook processed",
      })
    );
  });

  test("voids pending discount redemption when payment fails", async () => {
    const { POST } = await import("@/app/api/scalev/webhook/route");
    const payload = JSON.stringify({
      event: "order.payment_status_changed",
      data: {
        id: 99,
        pg_reference_id: "pg-1",
        payment_status: "expired",
        payment_method: "qris",
      },
    });

    const response = await POST(
      new Request("http://localhost/api/scalev/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Scalev-Hmac-Sha256": signPayload(payload),
        },
        body: payload,
      }) as never
    );

    expect(response.status).toBe(200);
    expect(transitionOrderPaymentStateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: "order-1",
        targetStatus: "FAILED",
      })
    );
    expect(markDiscountRedemptionVoidMock).toHaveBeenCalledWith("order-1");
    expect(createVoucherOnPaymentSuccessMock).not.toHaveBeenCalled();
  });

  test.each([
    ["pending", "Pending status recorded"],
    ["refunded", "Refund status recorded"],
  ])(
    "records accepted %s without completion or failure side effects",
    async (paymentStatus, expectedMessage) => {
      const { POST } = await import("@/app/api/scalev/webhook/route");
      const payload = JSON.stringify({
        event: "order.payment_status_changed",
        data: {
          id: 99,
          payment_status: paymentStatus,
          last_updated_at: "2026-09-14T11:58:00.000Z",
        },
      });

      const response = await POST(
        new Request("http://localhost/api/scalev/webhook", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Scalev-Hmac-Sha256": signPayload(payload),
          },
          body: payload,
        }) as never
      );

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({
        status: "ok",
        message: expectedMessage,
      });
      expect(markDiscountRedemptionSucceededMock).not.toHaveBeenCalled();
      expect(markDiscountRedemptionVoidMock).not.toHaveBeenCalled();
      expect(createVoucherOnPaymentSuccessMock).not.toHaveBeenCalled();
    }
  );

  test("asks Scalev to retry when discount redemption sync fails on completion", async () => {
    const { POST } = await import("@/app/api/scalev/webhook/route");
    const payload = JSON.stringify({
      event: "order.payment_status_changed",
      data: {
        id: 99,
        order_id: "scalev-1",
        pg_reference_id: "pg-1",
        payment_status: "paid",
        payment_method: "qris",
      },
    });

    markDiscountRedemptionSucceededMock.mockResolvedValue(false);

    const response = await POST(
      new Request("http://localhost/api/scalev/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Scalev-Hmac-Sha256": signPayload(payload),
        },
        body: payload,
      }) as never
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      status: "error",
      message: "Failed to synchronize discount redemption",
    });
    expect(createVoucherOnPaymentSuccessMock).not.toHaveBeenCalled();
    expect(sendMetaPurchaseEventMock).not.toHaveBeenCalled();
    expect(updateScalevWebhookEventMock).toHaveBeenCalledWith(
      "event-1",
      expect.objectContaining({
        processing_status: "failed",
        processing_message: "Failed to synchronize discount redemption",
      })
    );
  });

  test("acknowledges webhook when voiding discount redemption fails", async () => {
    const { POST } = await import("@/app/api/scalev/webhook/route");
    const payload = JSON.stringify({
      event: "order.payment_status_changed",
      data: {
        id: 99,
        pg_reference_id: "pg-1",
        payment_status: "expired",
        payment_method: "qris",
      },
    });

    markDiscountRedemptionVoidMock.mockResolvedValue(false);

    const response = await POST(
      new Request("http://localhost/api/scalev/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Scalev-Hmac-Sha256": signPayload(payload),
        },
        body: payload,
      }) as never
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      status: "ok",
      message: "Failed to void discount redemption",
    });
    expect(createVoucherOnPaymentSuccessMock).not.toHaveBeenCalled();
    expect(updateScalevWebhookEventMock).toHaveBeenCalledWith(
      "event-1",
      expect.objectContaining({
        processing_status: "failed",
        processing_message: "Failed to void discount redemption",
      })
    );
  });

  test.each([
    "not_found",
    "missing_provider_event_at",
    "version_conflict",
    "stale_provider_event",
    "transition_rejected",
    "database_error",
  ] as const)(
    "records %s and stops every downstream payment side effect",
    async (reason) => {
      const { POST } = await import("@/app/api/scalev/webhook/route");
      transitionOrderPaymentStateMock.mockResolvedValue({
        accepted: false,
        changed: false,
        reason,
      });
      const payload = JSON.stringify({
        event: "order.payment_status_changed",
        data: {
          id: 99,
          pg_reference_id: "pg-1",
          payment_status: "paid",
          paid_time: "2026-09-14T11:58:00.000Z",
        },
      });

      const response = await POST(
        new Request("http://localhost/api/scalev/webhook", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Scalev-Hmac-Sha256": signPayload(payload),
          },
          body: payload,
        }) as never
      );

      if (reason === "database_error") {
        expect(response.status).toBe(503);
      } else {
        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toEqual({
          status: "ok",
          message: "Payment state update rejected",
        });
      }
      expect(transitionOrderPaymentStateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          providerEventAt: "2026-09-14T11:58:00.000Z",
        })
      );
      expect(updateScalevWebhookEventMock).toHaveBeenCalledWith(
        "event-1",
        expect.objectContaining({
          processing_message: `Payment state update rejected: ${reason}`,
        })
      );
      expect(markDiscountRedemptionSucceededMock).not.toHaveBeenCalled();
      expect(markDiscountRedemptionVoidMock).not.toHaveBeenCalled();
      expect(createVoucherOnPaymentSuccessMock).not.toHaveBeenCalled();
    }
  );

  test("accepted idempotent completion re-fetches and may retry fulfillment", async () => {
    const { POST } = await import("@/app/api/scalev/webhook/route");
    transitionOrderPaymentStateMock.mockResolvedValue({
      accepted: true,
      changed: false,
      reason: "idempotent",
      previousStatus: "COMPLETED",
      currentStatus: "COMPLETED",
      stateVersion: 8,
    });
    getOrderForStatusByIdMock.mockResolvedValue({
      id: "order-1",
      payment_order_id: "KSP-123",
      payment_status: "COMPLETED",
      payment_provider: "scalev",
    });
    const payload = JSON.stringify({
      event: "order.payment_status_changed",
      data: { id: 99, payment_status: "paid" },
    });

    await POST(
      new Request("http://localhost/api/scalev/webhook", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Scalev-Hmac-Sha256": signPayload(payload),
        },
        body: payload,
      }) as never
    );

    expect(getOrderForStatusByIdMock).toHaveBeenCalledWith("order-1");
    expect(createVoucherOnPaymentSuccessMock).toHaveBeenCalledWith(
      expect.objectContaining({ payment_status: "COMPLETED" })
    );
  });

  describe("paid-order verification against Scalev", () => {
    const paidPayload = JSON.stringify({
      event: "order.payment_status_changed",
      data: {
        id: "01a0a3c9-8c50-7bd7-9086-9a33c5bcc8e6",
        order_id: "scalev-1",
        pg_reference_id: "pg-1",
        payment_status: "paid",
        payment_method: "qris",
        customer: { email: "buyer@example.com", phone: "6281234567890" },
      },
    });

    async function postPaid() {
      const { POST } = await import("@/app/api/scalev/webhook/route");
      return POST(
        new Request("http://localhost/api/scalev/webhook", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Scalev-Hmac-Sha256": signPayload(paidPayload),
          },
          body: paidPayload,
        }) as never
      );
    }

    test("rejects completion when Scalev reports less paid than the stored total", async () => {
      retrieveScalevOrderMock.mockResolvedValue({
        id: "01a0a3c9-8c50-7bd7-9086-9a33c5bcc8e6",
        payment_status: "paid",
        gross_revenue: "1000.00",
        store: { unique_id: "store-1" },
      });

      const response = await postPaid();

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({
        status: "ok",
        message: "Payment verification rejected",
      });
      expect(transitionOrderPaymentStateMock).not.toHaveBeenCalled();
      expect(markDiscountRedemptionSucceededMock).not.toHaveBeenCalled();
      expect(createVoucherOnPaymentSuccessMock).not.toHaveBeenCalled();
      expect(updateScalevWebhookEventMock).toHaveBeenCalledWith(
        "event-1",
        expect.objectContaining({
          processing_status: "failed",
          processing_message: "Payment verification rejected: amount_mismatch",
        })
      );
    });

    test("rejects completion when the Scalev order belongs to another store", async () => {
      retrieveScalevOrderMock.mockResolvedValue({
        id: "01a0a3c9-8c50-7bd7-9086-9a33c5bcc8e6",
        payment_status: "paid",
        gross_revenue: "150000.00",
        store: { unique_id: "store-other" },
      });

      const response = await postPaid();

      expect(response.status).toBe(200);
      expect(transitionOrderPaymentStateMock).not.toHaveBeenCalled();
      expect(createVoucherOnPaymentSuccessMock).not.toHaveBeenCalled();
      expect(updateScalevWebhookEventMock).toHaveBeenCalledWith(
        "event-1",
        expect.objectContaining({
          processing_message: "Payment verification rejected: store_mismatch",
        })
      );
    });

    test("accepts buyer-paid fees above the stored total", async () => {
      retrieveScalevOrderMock.mockResolvedValue({
        id: "01a0a3c9-8c50-7bd7-9086-9a33c5bcc8e6",
        payment_status: "paid",
        gross_revenue: "152500.00",
        store: { unique_id: "store-1" },
      });

      const response = await postPaid();

      expect(response.status).toBe(200);
      expect(retrieveScalevOrderMock).toHaveBeenCalledWith(
        "01a0a3c9-8c50-7bd7-9086-9a33c5bcc8e6"
      );
      expect(createVoucherOnPaymentSuccessMock).toHaveBeenCalled();
    });

    test.each([
      ["no amount or store", { id: "01a0a3c9-8c50-7bd7-9086-9a33c5bcc8e6", payment_status: "paid" }],
      ["no store", { gross_revenue: "150000.00" }],
      ["no amount", { store: { unique_id: "store-1" } }],
      ["unparsable amount", { gross_revenue: "abc", store: { unique_id: "store-1" } }],
      ["blank store", { gross_revenue: "150000.00", store: { unique_id: "  " } }],
    ])(
      "returns 503 and does not fulfill when Scalev returns %s",
      async (_label, scalevOrder) => {
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
        retrieveScalevOrderMock.mockResolvedValue(scalevOrder);

        const response = await postPaid();

        expect(response.status).toBe(503);
        expect(transitionOrderPaymentStateMock).not.toHaveBeenCalled();
        expect(createVoucherOnPaymentSuccessMock).not.toHaveBeenCalled();
        const logged = JSON.stringify(warnSpy.mock.calls);
        expect(logged).toContain("payment_verification_incomplete");
        expect(logged).not.toContain("buyer@example.com");
        expect(logged).not.toContain("6281234567890");
        warnSpy.mockRestore();
      }
    );

    test("asks Scalev to retry when the order cannot be verified", async () => {
      retrieveScalevOrderMock.mockRejectedValue(new Error("network down"));

      const response = await postPaid();

      expect(response.status).toBe(503);
      expect(transitionOrderPaymentStateMock).not.toHaveBeenCalled();
      expect(createVoucherOnPaymentSuccessMock).not.toHaveBeenCalled();
    });

    test("verification logs never include buyer contact data", async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      retrieveScalevOrderMock.mockResolvedValue({
        id: "01a0a3c9-8c50-7bd7-9086-9a33c5bcc8e6",
        payment_status: "paid",
        gross_revenue: "1000.00",
        store: { unique_id: "store-other" },
        customer: { email: "buyer@example.com", phone: "6281234567890" },
      });

      await postPaid();

      const logged = JSON.stringify([
        ...errorSpy.mock.calls,
        ...warnSpy.mock.calls,
      ]);
      expect(logged).toContain("payment_verification_rejected");
      expect(logged).not.toContain("buyer@example.com");
      expect(logged).not.toContain("6281234567890");
      expect(logged).not.toContain("super-secret");
      errorSpy.mockRestore();
      warnSpy.mockRestore();
    });

    test("does not verify amounts for non-paid events", async () => {
      const { POST } = await import("@/app/api/scalev/webhook/route");
      const payload = JSON.stringify({
        event: "order.payment_status_changed",
        data: { id: 99, payment_status: "expired" },
      });

      await POST(
        new Request("http://localhost/api/scalev/webhook", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Scalev-Hmac-Sha256": signPayload(payload),
          },
          body: payload,
        }) as never
      );

      expect(retrieveScalevOrderMock).not.toHaveBeenCalled();
    });
  });

  describe("paid-without-voucher retries", () => {
    const paidPayload = JSON.stringify({
      event: "order.payment_status_changed",
      data: {
        id: "01a0a3c9-8c50-7bd7-9086-9a33c5bcc8e6",
        pg_reference_id: "pg-1",
        payment_status: "paid",
      },
    });

    async function postPaid() {
      const { POST } = await import("@/app/api/scalev/webhook/route");
      return POST(
        new Request("http://localhost/api/scalev/webhook", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Scalev-Hmac-Sha256": signPayload(paidPayload),
          },
          body: paidPayload,
        }) as never
      );
    }

    test("returns 5xx and raises a paid-without-voucher alert when issuance fails", async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      createVoucherOnPaymentSuccessMock.mockResolvedValue({
        success: false,
        error: "Failed to create voucher in database",
      });

      const response = await postPaid();

      expect(response.status).toBe(503);
      expect(updateScalevWebhookEventMock).toHaveBeenCalledWith(
        "event-1",
        expect.objectContaining({ processing_status: "failed" })
      );
      expect(JSON.stringify(errorSpy.mock.calls)).toContain(
        "paid_without_voucher"
      );
      errorSpy.mockRestore();
    });

    test("returns 5xx when issuance throws", async () => {
      createVoucherOnPaymentSuccessMock.mockRejectedValue(new Error("boom"));

      const response = await postPaid();

      expect(response.status).toBe(503);
    });

    test("a retried delivery of a failed event reprocesses idempotently", async () => {
      createScalevWebhookEventMock.mockResolvedValue({
        id: "event-1",
        processing_status: "failed",
        processed_at: "2026-12-05T03:00:00.000Z",
      });
      transitionOrderPaymentStateMock.mockResolvedValue({
        accepted: true,
        changed: false,
        reason: "idempotent",
        previousStatus: "COMPLETED",
        currentStatus: "COMPLETED",
        stateVersion: 3,
      });

      const response = await postPaid();

      expect(response.status).toBe(200);
      expect(createVoucherOnPaymentSuccessMock).toHaveBeenCalledTimes(1);
    });
  });
});
