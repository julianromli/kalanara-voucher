import { beforeEach, describe, expect, test } from "vitest";
import {
  clearInitialStatus,
  readInitialStatus,
  saveInitialStatus,
} from "@/lib/checkout/initial-status";
import type { PublicOrderStatusPayload } from "@/lib/scalev/types";

const payload: PublicOrderStatusPayload = {
  status: "pending",
  orderId: "KSP-123",
  paymentStatus: "PENDING",
  paymentMethod: "qris",
  paymentInstructions: { kind: "qris", qrString: "000201010212" },
  orderDetails: {
    customerName: "Faiz",
    customerEmail: "faiz@example.com",
    customerPhone: "081234567890",
    subtotalAmount: 450000,
    discountAmount: 0,
    totalAmount: 450000,
    createdAt: "2026-12-05T21:32:20.000Z",
    items: [{ serviceName: "Balinese Massage", quantity: 1, price: 450000 }],
  },
};

describe("initial status handoff", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  test("returns the saved payload for the same session and order", () => {
    saveInitialStatus("session-1", payload);

    expect(readInitialStatus("session-1", "KSP-123")).toEqual(payload);
  });

  test("ignores a payload saved for a different order", () => {
    saveInitialStatus("session-1", payload);

    expect(readInitialStatus("session-1", "KSP-999")).toBeNull();
  });

  test("returns null without a session, an order, or a saved payload", () => {
    expect(readInitialStatus(null, "KSP-123")).toBeNull();
    expect(readInitialStatus("session-1", null)).toBeNull();
    expect(readInitialStatus("session-1", "KSP-123")).toBeNull();
  });

  test("returns null for corrupt storage instead of throwing", () => {
    window.sessionStorage.setItem("kalanara:initial-status:session-1", "{nope");

    expect(readInitialStatus("session-1", "KSP-123")).toBeNull();
  });

  test("clear removes the payload", () => {
    saveInitialStatus("session-1", payload);
    clearInitialStatus("session-1");

    expect(readInitialStatus("session-1", "KSP-123")).toBeNull();
  });
});
