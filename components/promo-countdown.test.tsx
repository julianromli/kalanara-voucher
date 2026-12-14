import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PromoCountdown, formatPromoDeadline } from "@/components/promo-countdown";

const END = "2026-12-15T16:59:00.000Z"; // 15 Desember 2026, 23.59 WIB

describe("PromoCountdown", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("writes the deadline in WIB", () => {
    expect(formatPromoDeadline(END)).toBe("15 Desember 2026, 23.59 WIB");
  });

  it("counts down to the end and keeps ticking", () => {
    vi.setSystemTime(new Date("2026-12-14T16:59:00.000Z"));
    render(<PromoCountdown endAt={END} variant="card" />);

    expect(screen.getByText("1 hari 00:00:00")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText("23:59:59")).toBeInTheDocument();
  });

  it("shows the four units in the hero", () => {
    vi.setSystemTime(new Date("2026-12-14T14:57:57.000Z"));
    render(<PromoCountdown endAt={END} variant="hero" />);

    const hero = screen.getByTestId("promo-countdown-hero");
    expect(hero).toHaveTextContent("01Hari02Jam01Menit03Detik");
    expect(hero).toHaveTextContent("Sampai 15 Desember 2026, 23.59 WIB");
  });

  it("reads 'Promo berakhir' after the end", () => {
    vi.setSystemTime(new Date("2026-12-15T17:30:00.000Z"));
    render(<PromoCountdown endAt={END} variant="notice" />);

    expect(screen.getByTestId("promo-countdown-notice")).toHaveTextContent(
      "Promo berakhir."
    );
  });

  it("hides a day after the end", () => {
    vi.setSystemTime(new Date("2026-12-17T00:00:00.000Z"));
    const { container } = render(<PromoCountdown endAt={END} variant="card" />);

    expect(container).toBeEmptyDOMElement();
  });
});
