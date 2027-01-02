import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { FlashSaleTestimonials } from "@/components/flash-sale-testimonials";
import { DEFAULT_LANDING_COPY } from "@/lib/landingCopy";

it("derives initials from the name", () => {
  const testimonial = {
    id: "t1",
    for_text: "untuk mama",
    quote: "Bagus",
    name: "Arika Rahma",
    location: "Bekasi",
    sort_order: 1,
    is_active: true,
    created_at: "",
    updated_at: "",
    initials: "ZZ",
  };
  render(<FlashSaleTestimonials testimonials={[testimonial]} copy={DEFAULT_LANDING_COPY.testimonials} />);
  expect(screen.getByText("AR")).toBeInTheDocument();
  expect(screen.queryByText("ZZ")).toBeNull();
});
