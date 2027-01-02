import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
window.ResizeObserver = MockResizeObserver as unknown as typeof window.ResizeObserver;

const actions = vi.hoisted(() => ({ selfSignup: vi.fn(), registerMember: vi.fn() }));
vi.mock("@/lib/actions/members", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/ui/date-picker", () => ({
  DatePicker: ({ id, onChange }: { id: string; onChange: (date: Date) => void }) => (
    <input id={id} onChange={(event) => onChange(new Date(`${event.target.value}T00:00:00`))} />
  ),
}));

import { RegisterMemberDialog } from "@/components/admin/members/register-member-dialog";
import { SelfSignupForm } from "@/components/member/self-signup-form";

const child = `${new Date().getUTCFullYear() - 8}-01-01`;
const rejection = { status: "member_too_young", message: "Usia member minimal 15 tahun. Cek lagi tanggal lahirnya." };

function fill(birthDate: string) {
  fireEvent.change(screen.getByLabelText("Nama panggilan"), { target: { value: "Rina" } });
  fireEvent.change(screen.getByLabelText(/Nomor/), { target: { value: "81234567890" } });
  fireEvent.change(screen.getByLabelText("Tanggal lahir"), { target: { value: birthDate } });
}

beforeEach(() => vi.clearAllMocks());

describe("minimum age in the forms", () => {
  test("self sign-up checks the configured age before sending", async () => {
    render(<SelfSignupForm qrToken={"ab".repeat(16)} minAge={10} />);
    expect(screen.getByText(/Usia minimal 10 tahun/)).toBeInTheDocument();
    fill(child);
    fireEvent.click(screen.getByRole("button", { name: "Daftar jadi member" }));
    expect(await screen.findByText(/Usia member minimal 10 tahun/)).toBeInTheDocument();
    expect(actions.selfSignup).not.toHaveBeenCalled();
  });

  test("self sign-up shows the server's message at the birth date", async () => {
    actions.selfSignup.mockResolvedValueOnce(rejection);
    render(<SelfSignupForm qrToken={"ab".repeat(16)} />);
    fill("1990-01-01");
    fireEvent.click(screen.getByRole("button", { name: "Daftar jadi member" }));
    expect(await screen.findByText(rejection.message)).toHaveAttribute("id", "signup-birth-hint");
  });

  test("admin registration shows the server's message", async () => {
    actions.registerMember.mockResolvedValueOnce(rejection);
    render(<RegisterMemberDialog open onOpenChange={vi.fn()} onCreated={vi.fn()} onOpenExisting={vi.fn()} />);
    fill(child);
    fireEvent.click(screen.getByRole("button", { name: "Daftarkan member" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(rejection.message);
  });
});
