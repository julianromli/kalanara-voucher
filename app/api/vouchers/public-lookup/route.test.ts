import { NextRequest } from "next/server";
import { beforeEach, describe, expect, test, vi } from "vitest";

const { getVoucherByCodeMock } = vi.hoisted(() => ({
  getVoucherByCodeMock: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  getAdminClient: () => ({
    from: () => ({
      select: () => ({
        eq: (_column: string, code: string) => ({
          maybeSingle: async () => getVoucherByCodeMock(code),
        }),
      }),
    }),
  }),
}));

vi.mock("@/lib/auth/admin-rbac-server", () => ({
  logAdminAudit: vi.fn(),
  requireAdminPermission: vi.fn(),
}));

function lookup(code: string, ip = "192.0.2.1") {
  return new NextRequest(
    `https://voucher.kalanaraspa.com/api/vouchers/public-lookup?code=${encodeURIComponent(code)}`,
    { headers: { "x-forwarded-for": ip } }
  );
}

describe("GET /api/vouchers/public-lookup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getVoucherByCodeMock.mockResolvedValue({
      data: {
        id: "voucher-uuid-1",
        code: "KSP-2026-ABCD1234",
        recipient_name: "Faiz Intifada",
        recipient_email: "faiz@example.com",
        recipient_phone: "6281234567890",
        buyer_email: "buyer@example.com",
        order_id: "order-uuid-1",
        expiry_date: "2027-01-01",
        is_redeemed: false,
        voided_at: "2026-12-01T00:00:00Z",
        void_reason: "alasan internal",
        voucher_sessions: [
          { id: "session-uuid-1", position: 1, treatment_name: "Signature Massage", duration: 90, redeemed_at: null },
        ],
        amount: 450000,
        services: {
          name: "Signature Massage",
          duration: 90,
          image_url: null,
        },
      },
      error: null,
    });
  });

  test("returns only the fields the verify page renders", async () => {
    const { GET } = await import("@/app/api/vouchers/public-lookup/route");

    const response = await GET(lookup("ksp-2026-abcd1234"));

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.found).toBe(true);
    expect(Object.keys(body.voucher).sort()).toEqual(
      ["amount", "code", "expiryDate", "isRedeemed", "recipientName", "service", "sessions", "status"].sort()
    );
    expect(Object.keys(body.voucher.service).sort()).toEqual(
      ["duration", "image", "name"].sort()
    );
    expect(body.voucher.status).toBe("VOIDED");
    expect(body.voucher.sessions).toEqual([
      { position: 1, name: "Signature Massage", duration: 90, redeemed: false },
    ]);
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("session-uuid-1");
    expect(serialized).not.toContain("alasan internal");
    expect(serialized).not.toContain("voucher-uuid-1");
    expect(serialized).not.toContain("faiz@example.com");
    expect(serialized).not.toContain("6281234567890");
    expect(serialized).not.toContain("order-uuid-1");
  });

  test.each(["", "KSP-2026-ABC", "KSP-2026-ABCD1234'; drop", "x".repeat(500)])(
    "rejects malformed code %j without touching the database",
    async (code) => {
      const { GET } = await import("@/app/api/vouchers/public-lookup/route");

      const response = await GET(lookup(code, "192.0.2.50"));

      expect([400, 404]).toContain(response.status);
      expect(getVoucherByCodeMock).not.toHaveBeenCalled();
    }
  );
});
