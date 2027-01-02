import { render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const getPublicServiceById = vi.hoisted(() => vi.fn());
vi.mock("@/lib/publicServices", async (original) => ({
  ...(await original<typeof import("@/lib/publicServices")>()),
  getPublicServiceById,
}));
vi.mock("@/lib/promoCountdown", () => ({ getPromoCountdownEndAt: async () => null }));
vi.mock("@/components/track-view-content", () => ({ TrackViewContent: () => null }));
vi.mock("@/context/ToastContext", () => ({ useToast: () => ({ showToast: vi.fn() }) }));

import VoucherDetailPage, { generateMetadata } from "./page";
import { useCartStore } from "@/store/cart-store";

it("shows catalog pricing and bundle contents and refreshes the cart", async () => {
  useCartStore.setState({
    items: [{ id: "c1", service: { id: "b1", name: "Trio", description: "", duration: 90, price: 1 } }],
  });
  getPublicServiceById.mockResolvedValue({
    id: "b1",
    name: "Trio",
    description: "3x Me Time (Footbath, Body Massage)",
    duration: 90,
    price: 450000,
    base_price: 500000,
    compare_at_price: 600000,
    kind: "bundle",
    image_url: "/x.jpg",
    category_relation: { id: "c", slug: "paket", name: "Paket", is_active: true },
    location_name: "Lantai 2",
    promotion: { id: "p", name: "Flash Sale 1.1", ends_at: "2099-01-01T00:00:00Z" },
    session_count: 3,
    components: [{ name: "Me Time", quantity: 3, resolved_duration: 90 }],
  });
  const params = Promise.resolve({ id: "b1" });

  expect((await generateMetadata({ params })).description).toBe("3x Me Time");
  render(await VoucherDetailPage({ params }));

  expect(screen.getByText("Paket · Lantai 2")).toBeInTheDocument();
  expect(screen.getByText("Flash Sale 1.1")).toBeInTheDocument();
  expect(screen.getByText(/Hemat Rp\s?150\.000 \(25%\)/)).toBeInTheDocument();
  expect(screen.getByText("3 sesi")).toBeInTheDocument();
  expect(screen.getByText("3x Me Time")).toBeInTheDocument();
  expect(screen.getByText("Footbath, Body Massage")).toBeInTheDocument();
  expect(screen.getByTestId("promo-countdown-notice")).toBeInTheDocument();
  await waitFor(() => expect(useCartStore.getState().items[0].service.price).toBe(450000));
});
