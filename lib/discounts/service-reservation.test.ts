import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  maybeSingle: vi.fn(),
  codeEq: vi.fn(),
  codeSelect: vi.fn(),
  in: vi.fn(),
  customerEq: vi.fn(),
  customer: vi.fn(),
  write: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  getAdminClient: () => ({
    from: (table: string) => {
      const written = (payload: Record<string, unknown>) => {
        mocks.write(payload);
        const result = { select: () => ({ single: async () => ({ data: payload, error: null }) }) };
        return { ...result, eq: () => result };
      };
      if (table === "discount_codes") {
        return {
          select: (columns: string) => {
            mocks.codeSelect(columns);
            return {
              eq: (...args: unknown[]) => {
                mocks.codeEq(...args);
                return { maybeSingle: mocks.maybeSingle };
              },
            };
          },
          insert: written,
          update: written,
        };
      }
      if (table === "discount_code_redemptions") {
        return { select: () => ({ eq: () => ({ in: mocks.in }) }) };
      }
      if (table === "customers") {
        return {
          select: () => ({
            eq: (...args: unknown[]) => {
              mocks.customerEq(...args);
              return { maybeSingle: mocks.customer };
            },
          }),
        };
      }
      throw new Error(`Unexpected table mock: ${table}`);
    },
  }),
}));

import {
  createDiscountCodeRecord,
  updateDiscountCodeRecord,
  validateDiscountForCheckout,
} from "@/lib/discounts/service";

const code = {
  id: "discount-1",
  code: "HEMAT10",
  is_active: true,
  discount_type: "PERCENTAGE",
  discount_value: 10,
  starts_at: null,
  ends_at: null,
  max_total_uses: 1,
  max_uses_per_customer: 1,
  created_at: "2026-05-03T00:00:00.000Z",
  updated_at: "2026-05-03T00:00:00.000Z",
};
const input = {
  discountCode: " hemat10 ",
  subtotalAmount: 450000,
  customerEmail: "faiz@example.com",
  customerPhone: "081234567890",
};
const otherUse = {
  customer_id: "customer-9",
  customer_email_normalized: "other@example.com",
  customer_phone_normalized: "6289999999999",
};

describe("discount validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.maybeSingle.mockResolvedValue({ data: code, error: null });
    mocks.in.mockResolvedValue({ data: [], error: null });
    mocks.customer.mockResolvedValue({ data: null, error: null });
  });

  test("looks the code up by its canonical `code`", async () => {
    await expect(validateDiscountForCheckout(input)).resolves.toMatchObject({
      valid: true,
      quote: { code: "HEMAT10", discountAmount: 45000 },
    });
    expect(mocks.codeEq).toHaveBeenCalledWith("code", "HEMAT10");
    expect(mocks.codeSelect.mock.calls[0][0]).not.toMatch(/normalized_code|\*/);
  });

  test("counts pending redemptions when validating discount availability", async () => {
    mocks.in.mockResolvedValue({ data: [otherUse], error: null });

    await expect(validateDiscountForCheckout(input)).resolves.toEqual({
      valid: false,
      reason: "GLOBAL_LIMIT_REACHED",
      message: "Kuota kode diskon sudah habis.",
    });
    expect(mocks.in).toHaveBeenCalledWith("status", ["PENDING", "SUCCEEDED"]);
  });

  describe("per-customer limit", () => {
    beforeEach(() => {
      mocks.maybeSingle.mockResolvedValue({ data: { ...code, max_total_uses: null }, error: null });
    });

    test.each([
      { customer_id: "customer-1" },
      { customer_email_normalized: "faiz@example.com" },
      { customer_phone_normalized: "6281234567890" },
    ])("matches %j", async (match) => {
      mocks.customer.mockResolvedValue({ data: { id: "customer-1" }, error: null });
      mocks.in.mockResolvedValue({ data: [{ ...otherUse, ...match }], error: null });

      await expect(validateDiscountForCheckout(input)).resolves.toMatchObject({
        valid: false,
        reason: "CUSTOMER_LIMIT_REACHED",
      });
    });

    test("finds the customer by phone key", async () => {
      mocks.in.mockResolvedValue({ data: [otherUse], error: null });

      await expect(
        validateDiscountForCheckout({ ...input, customerPhone: "+62 0812 3456 7890" })
      ).resolves.toMatchObject({ valid: true });
      expect(mocks.customerEq).toHaveBeenCalledWith("phone", "6281234567890");
    });

    test("fails closed when the customer lookup fails", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      mocks.in.mockResolvedValue({ data: [otherUse], error: null });
      mocks.customer.mockResolvedValue({ data: null, error: { message: "boom" } });

      await expect(validateDiscountForCheckout(input)).rejects.toThrow("Gagal memeriksa kuota kode diskon.");
    });
  });

  test("writes only the canonical code", async () => {
    const form = { code: " baru ", discountType: "PERCENTAGE" as const, discountValue: 5, isActive: true };
    await createDiscountCodeRecord(form);
    await updateDiscountCodeRecord("discount-1", form);

    expect(mocks.write).toHaveBeenCalledTimes(2);
    for (const [payload] of mocks.write.mock.calls) {
      expect(payload.code).toBe("BARU");
      expect(payload).not.toHaveProperty("normalized_code");
    }
  });
});
