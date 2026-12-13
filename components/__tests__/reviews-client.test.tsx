import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ReviewsClient } from "@/components/admin/reviews-client";
import { ToastProvider } from "@/context/ToastContext";
import { deleteReview } from "@/lib/actions/reviews";
import type { ReviewAdminListRow } from "@/lib/actions/reviews";
import type { AdminPage } from "@/lib/actions/admin-pagination";

const replace = vi.fn();
let currentSearchParams = "page=2&query=awal&rating=5";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace }),
  usePathname: () => "/admin/reviews",
  useSearchParams: () => new URLSearchParams(currentSearchParams),
}));

vi.mock("@/components/admin/dashboard-header", () => ({
  DashboardHeader: () => <div data-testid="dashboard-header" />,
}));

vi.mock("@/lib/actions/reviews", () => ({
  deleteReview: vi.fn(),
}));

const review: ReviewAdminListRow = {
  id: "review-1",
  rating: 5,
  comment: "Sangat nyaman",
  customer_name: "Ayu",
};

const initialPage: AdminPage<ReviewAdminListRow> = {
  rows: [review],
  page: 2,
  pageSize: 25,
  totalCount: 26,
  totalPages: 2,
};

class MockPointerEvent extends Event {
  button: number;
  ctrlKey: boolean;
  pointerType: string;

  constructor(type: string, props: PointerEventInit = {}) {
    super(type, props);
    this.button = props.button || 0;
    this.ctrlKey = props.ctrlKey || false;
    this.pointerType = props.pointerType || "mouse";
  }
}

window.PointerEvent = MockPointerEvent as unknown as typeof PointerEvent;
window.HTMLElement.prototype.scrollIntoView = vi.fn();
window.HTMLElement.prototype.hasPointerCapture = vi.fn();
window.HTMLElement.prototype.releasePointerCapture = vi.fn();

function renderComponent() {
  return render(
    <ToastProvider>
      <ReviewsClient initialPage={initialPage} />
    </ToastProvider>,
  );
}

describe("ReviewsClient pagination", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentSearchParams = "page=2&query=awal&rating=5";
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test("debounces URL-owned search for 300ms, resets page, and preserves scroll", () => {
    vi.useFakeTimers();
    renderComponent();

    fireEvent.change(screen.getByPlaceholderText("Cari ulasan..."), {
      target: { value: "ayu spa" },
    });

    expect(replace).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(299));
    expect(replace).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));

    expect(replace).toHaveBeenCalledWith(
      "/admin/reviews?query=ayu+spa&rating=5",
      { scroll: false },
    );
  });

  test("filter changes immediately and include the current typed query before debounce", async () => {
    const user = userEvent.setup();
    renderComponent();

    fireEvent.change(screen.getByPlaceholderText("Cari ulasan..."), {
      target: { value: "query terbaru" },
    });
    await user.click(screen.getByRole("combobox"));
    await user.click(screen.getByRole("option", { name: "4 bintang" }));

    expect(replace).toHaveBeenCalledWith(
      "/admin/reviews?query=query+terbaru&rating=4",
      { scroll: false },
    );
  });

  test("filter changes preserve the settled URL query when search has no local edit", async () => {
    const user = userEvent.setup();
    const view = renderComponent();

    currentSearchParams = "page=2&query=hasil+navigasi&rating=5";
    view.rerender(
      <ToastProvider>
        <ReviewsClient initialPage={initialPage} />
      </ToastProvider>,
    );
    await user.click(screen.getByRole("combobox"));
    await user.click(screen.getByRole("option", { name: "4 bintang" }));

    expect(replace).toHaveBeenCalledWith(
      "/admin/reviews?query=hasil+navigasi&rating=4",
      { scroll: false },
    );
  });

  test("renders only supplied rows and shows count/page controls", () => {
    renderComponent();

    expect(screen.getByText("Ayu")).toBeInTheDocument();
    expect(screen.getByText("26 ulasan")).toBeInTheDocument();
    expect(
      screen.getByRole("navigation", { name: "Navigasi halaman ulasan" }),
    ).toBeInTheDocument();
    expect(screen.getByText("26 ulasan")).toHaveAttribute("aria-live", "polite");
    expect(screen.getByText("Halaman 2 dari 2")).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(
      screen.getByRole("button", { name: "Sebelumnya" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Berikutnya" }),
    ).toBeDisabled();
  });

  test("hides a deleted review optimistically and relies on server revalidation", async () => {
    let resolveDelete!: (value: boolean) => void;
    vi.mocked(deleteReview).mockReturnValue(
      new Promise<boolean>((resolve) => {
        resolveDelete = resolve;
      }),
    );
    renderComponent();

    fireEvent.click(screen.getByRole("button", { name: "Hapus" }));

    expect(deleteReview).toHaveBeenCalledWith("review-1");
    expect(screen.queryByText("Ayu")).not.toBeInTheDocument();

    await act(async () => {
      resolveDelete(true);
    });

    expect(await screen.findByText("Ulasan berhasil dihapus.")).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  test("restores the review when deletion fails", async () => {
    vi.mocked(deleteReview).mockResolvedValue(false);
    renderComponent();

    fireEvent.click(screen.getByRole("button", { name: "Hapus" }));

    expect(await screen.findByText("Gagal menghapus ulasan.")).toBeInTheDocument();
    expect(await screen.findByText("Ayu")).toBeInTheDocument();
  });
});
