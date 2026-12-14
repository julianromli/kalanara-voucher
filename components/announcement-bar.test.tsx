import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AnnouncementBar } from "@/components/announcement-bar";

describe("AnnouncementBar", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-14T10:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows announcement text without countdown numbers when the timer is off", () => {
    render(
      <AnnouncementBar
        text="Promo me time"
        countdownEndAt="2026-09-15T10:00:00.000Z"
        countdownEnabled={false}
      />
    );

    expect(screen.getByText("Promo me time")).toBeInTheDocument();
    expect(screen.queryByText("00:00:00")).not.toBeInTheDocument();
    expect(screen.queryByText("00:00:00:00")).not.toBeInTheDocument();
  });

  it("shows text only when the timer is on but no valid end date exists", () => {
    render(
      <AnnouncementBar text="Promo me time" countdownEnabled />
    );

    expect(screen.getByText("Promo me time")).toBeInTheDocument();
    expect(screen.queryByText("00:00:00")).not.toBeInTheDocument();
    expect(screen.queryByText("00:00:00:00")).not.toBeInTheDocument();
  });

  it("shows the same-day countdown after mount and keeps ticking", () => {
    render(
      <AnnouncementBar
        text="Promo me time"
        countdownEndAt="2026-09-14T12:00:00.000Z"
        countdownEnabled
      />
    );

    expect(screen.getByText(/Promo me time/)).toBeInTheDocument();
    expect(screen.getByText("02:00:00")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(screen.getByText("01:59:59")).toBeInTheDocument();
  });

  it("uses a four-part countdown when the end date is more than a day away", () => {
    render(
      <AnnouncementBar
        text="Promo me time"
        countdownEndAt="2026-09-16T12:00:00.000Z"
        countdownEnabled
      />
    );

    expect(screen.getByText("02:02:00:00")).toBeInTheDocument();
  });

  it("stops at zero and clears its interval", () => {
    const clearIntervalSpy = vi.spyOn(globalThis, "clearInterval");
    render(
      <AnnouncementBar
        text="Promo me time"
        countdownEndAt="2026-09-14T10:00:02.000Z"
        countdownEnabled
      />
    );

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(screen.getByText("PROMO BERAKHIR")).toBeInTheDocument();
    expect(screen.queryByText(/Promo me time/)).not.toBeInTheDocument();
    expect(clearIntervalSpy).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
