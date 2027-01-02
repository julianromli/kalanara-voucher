import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NewYearSurprise } from "@/components/new-year-surprise";
import { pickSurpriseGifts } from "@/components/services-section";
import { getSurpriseCopy } from "@/lib/seasonalPromoCopy";
import type { Service } from "@/lib/types";

vi.mock("@/context/ToastContext", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("@/components/new-year-fireworks", () => ({ NewYearFireworks: () => null }));

const END = "2027-01-04T16:59:00.000Z";
const copy = getSurpriseCopy(END)!;

const service = (id: string, name: string, price: number, listPrice: number | null, slug = "bundle-package"): Service => ({
  id,
  name,
  price,
  description: `${listPrice ? `Harga Normal : Rp ${listPrice.toLocaleString("id-ID")},-\n` : ""}Isi paket`,
  duration: 90,
  category: { id: slug, slug, name: slug, isActive: true },
  image: "",
});

const services = [
  service("a", "BEST DEAL BUY 4 GET 1 - Flash Sale 1.1", 1120000, 1400000),
  service("b", "Trio Favorit - Flash Sale 1.1 (Me Time + Deep Sleep)", 649000, 790000),
  service("c", "Bareng Bestie (2x Me Time) - Flash Sale 1.1", 399000, 460000),
  service("d", "Buat Aku, Buat Ibu - Flash Sale 1.1", 475000, 560000),
  service("e", "Tanpa diskon", 100000, null),
  service("f", "Me Time", 207000, 230000, "lantai-2"),
];

describe("new year surprise", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-02T00:00:00+07:00"));
  });
  afterEach(() => vi.useRealTimers());

  it("offers only bundles with a real saving, cheapest first, without promo words", () => {
    expect(pickSurpriseGifts(services).map((gift) => gift.name)).toEqual([
      "Bareng Bestie (2x Me Time)",
      "Buat Aku, Buat Ibu",
      "Trio Favorit (Me Time + Deep Sleep)",
    ]);
  });

  it("reveals a bundle after an envelope is picked", () => {
    render(<NewYearSurprise copy={copy} gifts={pickSurpriseGifts(services)} endAt={END} />);
    fireEvent.click(screen.getByRole("button", { name: /Ada kejutan buat kamu/ }));
    fireEvent.click(screen.getByRole("button", { name: "Buka amplop 2" }));
    act(() => void vi.advanceTimersByTime(1000));
    expect(screen.getByRole("heading", { name: /Kamu hemat/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ambil sekarang" })).toBeInTheDocument();
  });

  it("shows the contents and promotion of a catalog bundle", () => {
    const gifts = pickSurpriseGifts([
      {
        ...service("g", "Trio", 300000, null, "lainnya"),
        kind: "bundle",
        compareAtPrice: 400000,
        sessionCount: 3,
        components: [{ name: "Me Time", quantity: 3, duration: 90 }],
        promotion: { id: "p", name: "Promo Tahun Baru", endsAt: END },
      },
    ]);
    render(<NewYearSurprise copy={copy} gifts={gifts} endAt={END} />);
    fireEvent.click(screen.getByRole("button", { name: /Ada kejutan buat kamu/ }));
    fireEvent.click(screen.getByRole("button", { name: "Buka amplop 1" }));
    act(() => void vi.advanceTimersByTime(1000));
    expect(screen.getByText("Promo Tahun Baru")).toBeInTheDocument();
    expect(screen.getByText("3 sesi")).toBeInTheDocument();
    expect(screen.getByText("3x Me Time")).toBeInTheDocument();
  });

  it("is gone once the promo has ended or has no bundles", () => {
    const { container, rerender } = render(<NewYearSurprise copy={copy} gifts={[]} endAt={END} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<NewYearSurprise copy={copy} gifts={pickSurpriseGifts(services)} endAt="2027-01-01T00:00:00+07:00" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("exists only during the new year promo", () => {
    expect(getSurpriseCopy(null)).toBeNull();
    expect(getSurpriseCopy("2027-02-02T16:59:00.000Z")).toBeNull();
  });
});
