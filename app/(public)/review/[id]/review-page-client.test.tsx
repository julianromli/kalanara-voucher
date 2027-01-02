import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { ToastProvider } from "@/context/ToastContext";
import { ReviewPageClient } from "@/app/(public)/review/[id]/review-page-client";

const push = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push,
  }),
}));

describe("ReviewPageClient", () => {
  test.each([
    ["not_redeemed", "Voucher belum dipakai"],
    ["already_reviewed", "Ulasan sudah diterima"],
  ] as const)("explains %s instead of showing the form", (eligibility, title) => {
    render(
      <ToastProvider>
        <ReviewPageClient
          voucher={{ service: { name: "Relaxing Massage", image: "" }, eligibility }}
          submitReview={vi.fn()}
        />
      </ToastProvider>
    );

    expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
    expect(screen.getByText("Relaxing Massage")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Kirim Ulasan/i })).not.toBeInTheDocument();
  });

  test("submits review data for a server-provided voucher", async () => {
    const submitReview = vi
      .fn()
      .mockResolvedValue({ success: true, error: undefined });

    render(
      <ToastProvider>
        <ReviewPageClient
          voucher={{
            service: {
              name: "Relaxing Massage",
              image: "https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=200&q=80",
            },
          }}
          submitReview={submitReview}
        />
      </ToastProvider>
    );

    fireEvent.click(screen.getByRole("radio", { name: /beri rating 1 bintang/i }));
    fireEvent.change(screen.getByLabelText("Nama Anda (opsional)"), {
      target: { value: "Faiz" },
    });
    fireEvent.change(
      screen.getByLabelText("Ceritakan lebih lanjut (opsional)"),
      {
        target: { value: "Great treatment" },
      }
    );
    fireEvent.click(screen.getByRole("button", { name: /Kirim Ulasan/i }));

    await waitFor(() => {
      expect(submitReview).toHaveBeenCalledWith({
        rating: 1,
        comment: "Great treatment",
        customerName: "Faiz",
      });
    });

    expect(await screen.findByText("Terima Kasih!")).toBeInTheDocument();
  });

  test("shows an error toast when submitReview rejects", async () => {
    const submitReview = vi.fn().mockRejectedValue(new Error("network failure"));
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    render(
      <ToastProvider>
        <ReviewPageClient
          voucher={{
            service: {
              name: "Relaxing Massage",
              image: "https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=200&q=80",
            },
          }}
          submitReview={submitReview}
        />
      </ToastProvider>
    );

    fireEvent.click(screen.getByRole("radio", { name: /beri rating 1 bintang/i }));
    fireEvent.click(screen.getByRole("button", { name: /Kirim Ulasan/i }));

    expect(
      await screen.findByText("Gagal mengirim review. Silakan coba lagi.")
    ).toBeInTheDocument();

    consoleErrorSpy.mockRestore();
  });
});
