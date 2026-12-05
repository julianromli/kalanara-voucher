import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import PaymentRedirectingPage, { metadata } from "./page";

describe("PaymentRedirectingPage", () => {
  test("renders branded checkout copy on a design-system card", () => {
    const { container } = render(<PaymentRedirectingPage />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Menyiapkan halaman pembayaran" })
    ).toBeInTheDocument();
    expect(screen.getByText("Kalanara Spa")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Jangan tutup tab ini. Kami sedang mengarahkan kamu ke pembayaran."
      )
    ).toBeInTheDocument();

    const shell = container.firstElementChild;
    expect(shell).toHaveClass("bg-background");
    expect(shell?.className).toMatch(/px-|pl-/);
    expect(shell?.className).toMatch(/safe-area-inset/);

    const card = shell?.querySelector(".bg-card");
    expect(card).toBeTruthy();
    expect(card).toHaveClass("border-border");
  });

  test("is excluded from search indexing", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.title).toBe("Menyiapkan halaman pembayaran");
  });
});
