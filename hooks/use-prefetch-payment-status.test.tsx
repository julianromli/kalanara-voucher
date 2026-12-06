import { renderHook } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { usePrefetchPaymentStatus } from "@/hooks/use-prefetch-payment-status";

const prefetch = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ prefetch }),
}));

describe("usePrefetchPaymentStatus", () => {
  test("prefetches the status page once the checkout page mounts", () => {
    renderHook(() => usePrefetchPaymentStatus());

    expect(prefetch).toHaveBeenCalledWith("/checkout/success");
  });
});
