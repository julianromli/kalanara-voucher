import { render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { AdminHelp } from "@/components/admin/admin-help";

vi.mock("@/components/admin/dashboard-header", () => ({
  DashboardHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));

describe("AdminHelp", () => {
  test("renders Indonesian help as native disclosure widgets", () => {
    const { container } = render(<AdminHelp />);

    expect(screen.getByRole("heading", { name: "Bantuan" })).toBeInTheDocument();
    expect(container.querySelectorAll("details").length).toBeGreaterThan(5);
    expect(screen.getByText("Apa beda Batalkan dan Arsipkan?")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Buka Voucher" })).toHaveAttribute(
      "href",
      "/admin/vouchers",
    );
  });

  test("does not describe features the admin does not have", () => {
    const { container } = render(<AdminHelp />);
    const text = container.textContent ?? "";

    expect(text).not.toMatch(/CSV|bulk|export|ekspor/i);
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  });
});
