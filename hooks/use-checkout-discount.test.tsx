import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { useCheckoutDiscount } from "@/hooks/use-checkout-discount";

const serviceIds = ["service-1"];
const pricing = {
  code: "HEMAT10",
  discountType: "PERCENTAGE",
  discountValue: 10,
  subtotalAmount: 450000,
  discountAmount: 45000,
  totalAmount: 405000,
};

describe("useCheckoutDiscount", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  test("applies a discount and normalizes its code", async () => {
    const showToast = vi.fn();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        pricing: {
          code: "HEMAT10",
          discountType: "PERCENTAGE",
          discountValue: 10,
          subtotalAmount: 450000,
          discountAmount: 45000,
          totalAmount: 405000,
        },
      }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() =>
      useCheckoutDiscount({
        customerEmail: " faiz@example.com ",
        customerPhone: "0812-3456 7890",
        serviceIds,
        showToast,
      })
    );

    act(() => result.current.setCodeInput("hemat10"));
    await act(() => result.current.applyDiscount());

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/discount-codes/preview",
      expect.objectContaining({
        body: JSON.stringify({
          customerEmail: "faiz@example.com",
          customerPhone: "0812 3456 7890",
          discountCode: "HEMAT10",
          serviceIds,
        }),
      })
    );
    expect(result.current.appliedDiscount?.code).toBe("HEMAT10");
    expect(result.current.codeInput).toBe("HEMAT10");
    expect(showToast).toHaveBeenCalledWith(
      "Kode diskon berhasil diterapkan.",
      "success"
    );
  });

  test("exposes a preview failure and clears an applied discount", async () => {
    const showToast = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({
          success: false,
          error: "Kode sudah tidak berlaku.",
        }),
      })
    );
    const { result } = renderHook(() =>
      useCheckoutDiscount({
        customerEmail: "faiz@example.com",
        customerPhone: "081234567890",
        serviceIds,
        showToast,
      })
    );

    act(() => result.current.setCodeInput("lama"));
    await act(() => result.current.applyDiscount());

    expect(result.current.appliedDiscount).toBeNull();
    expect(result.current.error).toBe("Kode sudah tidak berlaku.");
    expect(showToast).toHaveBeenCalledWith(
      "Kode sudah tidak berlaku.",
      "error"
    );
  });

  test("drops an applied discount when customer data or the items change", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ success: true, pricing }),
      })
    );
    const showToast = vi.fn();
    const { result, rerender } = renderHook(
      ({ customerEmail, ids }: { customerEmail: string; ids: string[] }) =>
        useCheckoutDiscount({
          customerEmail,
          customerPhone: "081234567890",
          serviceIds: ids,
          showToast,
        }),
      {
        initialProps: { customerEmail: "faiz@example.com", ids: serviceIds },
      }
    );

    act(() => result.current.setCodeInput("hemat10"));
    await act(() => result.current.applyDiscount());
    expect(result.current.appliedDiscount).not.toBeNull();

    rerender({ customerEmail: "baru@example.com", ids: serviceIds });
    expect(result.current.appliedDiscount).toBeNull();

    act(() => result.current.setCodeInput("hemat10"));
    await act(() => result.current.applyDiscount());
    expect(result.current.appliedDiscount).not.toBeNull();

    // A new array with the same items keeps the discount.
    rerender({ customerEmail: "baru@example.com", ids: ["service-1"] });
    expect(result.current.appliedDiscount).not.toBeNull();

    rerender({ customerEmail: "baru@example.com", ids: ["service-1", "service-2"] });
    expect(result.current.appliedDiscount).toBeNull();
  });

  test("ignores a preview that answers after the buyer changed their email", async () => {
    let resolvePreview: ((value: unknown) => void) | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise((resolve) => {
            resolvePreview = resolve;
          })
      )
    );
    const showToast = vi.fn();
    const { result, rerender } = renderHook(
      ({ customerEmail }: { customerEmail: string }) =>
        useCheckoutDiscount({
          customerEmail,
          customerPhone: "081234567890",
          serviceIds,
          showToast,
        }),
      { initialProps: { customerEmail: "faiz@example.com" } }
    );

    act(() => result.current.setCodeInput("hemat10"));
    let pending: Promise<void> | undefined;
    act(() => {
      pending = result.current.applyDiscount();
    });
    rerender({ customerEmail: "baru@example.com" });

    await act(async () => {
      resolvePreview?.({
        ok: true,
        json: async () => ({ success: true, pricing }),
      });
      await pending;
    });

    expect(result.current.appliedDiscount).toBeNull();
    await waitFor(() => expect(result.current.isApplying).toBe(false));
  });
});
