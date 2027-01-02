import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { ServicesSection } from "./services-section";
import type { Service } from "@/lib/types";
import { DEFAULT_LANDING_COPY } from "@/lib/landingCopy";
import { getDefaultServiceImageUrl } from "@/lib/utils/serviceImages";
import { ToastProvider } from "@/context/ToastContext";

import type { ImgHTMLAttributes } from "react";

function NextImageMock(props: ImgHTMLAttributes<HTMLImageElement> & {
  fill?: boolean;
  priority?: boolean;
}) {
  const imageProps = { ...props };
  delete imageProps.fill;
  delete imageProps.priority;

  // eslint-disable-next-line @next/next/no-img-element
  return <img alt={imageProps.alt ?? ""} {...imageProps} />;
}

vi.mock("next/image", () => ({
  default: NextImageMock,
}));

function renderServices(services: Service[]) {
  return render(
    <ToastProvider>
      <ServicesSection
        services={services}
        copy={DEFAULT_LANDING_COPY.services}
      />
    </ToastProvider>
  );
}

const mockServices: Service[] = [
  {
    id: "test-id-1",
    name: "Balinese Massage",
    description: "Traditional balinese massage",
    duration: 60,
    price: 150000,
    category: {
      id: "massage",
      slug: "massage",
      name: "Massage",
      isActive: true,
    },
    image: "/images/services/balinese.jpg",
  },
  {
    id: "test-id-2",
    name: "Missing Category Service",
    description: "Testing fallback",
    duration: 90,
    price: 200000,
    // @ts-expect-error - simulating runtime missing data
    category: null,
    image: "/images/services/facial.jpg",
  },
  {
    id: "test-id-3",
    name: "Fallback Image Service",
    description: "Testing image fallback",
    duration: 45,
    price: 100000,
    category: {
      id: "package",
      slug: "package",
      name: "Package",
      isActive: true,
    },
    image: "",
  },
];

describe("ServicesSection", () => {
  it("renders duration, category, and name for a valid service", () => {
    renderServices([mockServices[0]]);

    expect(screen.getByText("60 menit")).toBeInTheDocument();
    expect(screen.getByText("Massage")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Balinese Massage" })
    ).toBeInTheDocument();
  });

  it("handles missing category data gracefully without crashing", () => {
    renderServices([mockServices[1]]);

    expect(screen.getByText("90 menit")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Missing Category Service" })
    ).toBeInTheDocument();
    expect(screen.queryByText("Massage")).not.toBeInTheDocument();
    // No invented location when the category is missing
    expect(screen.queryByText(/Kalanara Outlet/)).not.toBeInTheDocument();
  });

  it("shows a branded tile instead of a stock photo when the image is missing", () => {
    renderServices([
      mockServices[2],
      { ...mockServices[2], id: "stock", image: getDefaultServiceImageUrl() },
    ]);

    expect(screen.getAllByTestId("service-photo-fallback")).toHaveLength(2);
    expect(
      screen.queryByRole("img", { name: "Fallback Image Service" })
    ).not.toBeInTheDocument();
  });

  it("keeps a single-column catalog on small phones", () => {
    const { container } = renderServices(mockServices);
    const grid = container.querySelector("#services ul");

    expect(grid?.className).toContain("grid-cols-1");
    expect(grid?.className).toContain("sm:grid-cols-2");
    expect(grid?.className).toContain("lg:grid-cols-3");
    expect(container.querySelector("#services")?.className).toContain("scroll-mt-36");
  });

  it("renders fully without waiting for scroll (no hidden entrance state)", () => {
    const { container } = renderServices(mockServices);

    expect(container.querySelector(".opacity-0")).toBeNull();
    expect(container.querySelector("[class*='animate-']")).toBeNull();
  });

  it("keeps price and the detail link visually separate", () => {
    renderServices([mockServices[0]]);

    const detailLink = screen.getByRole("link", { name: /lihat detail/i });
    const priceRow = detailLink.parentElement;

    expect(detailLink).toHaveAttribute("href", "/voucher/test-id-1");
    expect(priceRow?.textContent).toMatch(/Rp/);
    expect(priceRow?.className).toContain("gap-x-3");
    expect(detailLink.className).toContain("shrink-0");
    expect(detailLink.className).toContain("min-h-11");
  });

  it("strips the leaked harga normal line and the duplicated duration", () => {
    renderServices([
      {
        ...mockServices[0],
        name: "Me Time (60 menit)",
        description: "Harga Normal : Rp 150.000,-\n\nFootbath, Body Massage",
      },
    ]);

    expect(screen.getByRole("heading", { name: "Me Time" })).toBeInTheDocument();
    expect(screen.getByText("Footbath, Body Massage")).toBeInTheDocument();
    expect(screen.queryByText(/harga normal/i)).not.toBeInTheDocument();
  });

  it("shows the list price struck through only when it is a discount", () => {
    renderServices([
      {
        ...mockServices[0],
        description: "Harga Normal : Rp 200.000,-\nFootbath",
      },
    ]);

    const listPrice = screen.getByText(/200\.000/);
    expect(listPrice.closest("s")).not.toBeNull();
  });

  it("lifts bundles above the catalog, biggest saving first, with the saving shown", () => {
    const bundleCategory = {
      id: "bundle",
      slug: "bundle-package",
      name: "Bundle Package",
      isActive: true,
    };
    renderServices([
      mockServices[0],
      {
        ...mockServices[0],
        id: "bestie",
        name: "Bareng Bestie",
        price: 399000,
        description: "Harga Normal : Rp 460.000,-\n2x Me Time",
        category: bundleCategory,
      },
      {
        ...mockServices[0],
        id: "b4g1",
        name: "Buy 4 Get 1",
        price: 1120000,
        description: "Harga Normal : Rp 1.400.000,-\n5 voucher",
        category: bundleCategory,
      },
    ]);

    const region = screen.getByRole("region", { name: "Paket bundle" });
    const headings = region.querySelectorAll("h3");
    expect([...headings].map((h) => h.textContent)).toEqual([
      "Buy 4 Get 1",
      "Bareng Bestie",
    ]);
    expect(region.textContent).toMatch(/Hemat Rp\s?280\.000/);
    expect(region.textContent).toContain("(20%)");
    expect(
      region.querySelector("h3")?.textContent
    ).not.toBe("Balinese Massage");
  });

  it("badges a discounted single package with its saving", () => {
    renderServices([
      {
        ...mockServices[0],
        price: 207000,
        description: "Harga Normal : Rp 230.000,-\nFootbath",
      },
    ]);

    expect(screen.getByText(/Hemat Rp\s?23\.000/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Paket bundle" })).toBeNull();
  });

  it("renders catalog prices, promotion labels and bundle contents", () => {
    renderServices([
      {
        ...mockServices[0],
        kind: "single",
        price: 120000,
        compareAtPrice: 150000,
        location: "Lantai 2",
        promotion: { id: "p", name: "Flash Sale 1.1", endsAt: "2099-01-01T00:00:00Z" },
      },
      {
        ...mockServices[0],
        id: "bundle",
        name: "Trio",
        kind: "bundle",
        price: 300000,
        compareAtPrice: 400000,
        sessionCount: 3,
        components: [{ name: "Me Time", quantity: 3, duration: 90 }],
        description: "3x Me Time",
      },
    ]);

    expect(screen.getByText("Flash Sale 1.1")).toBeInTheDocument();
    expect(screen.getByText("Lantai 2")).toBeInTheDocument();
    expect(screen.getByText(/Hemat Rp\s?30\.000/)).toBeInTheDocument();
    expect(screen.getAllByTestId("promo-countdown-card")).toHaveLength(1);

    const region = screen.getByRole("region", { name: "Paket bundle" });
    expect(region.textContent).toContain("3 sesi");
    expect(region.textContent).toContain("(25%)");
    expect(screen.getAllByText("3x Me Time")).toHaveLength(1);
    expect(screen.getByText("90 menit")).toBeInTheDocument();
  });
});
