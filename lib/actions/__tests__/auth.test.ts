import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  maybeSingle: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      signInWithPassword: mocks.signInWithPassword,
      signOut: mocks.signOut,
    },
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: mocks.maybeSingle }),
      }),
    }),
  }),
}));

import { login, logout } from "@/lib/actions/auth";

function formData(email: string, password: string) {
  const data = new FormData();
  data.set("email", email);
  data.set("password", password);
  return data;
}

const initialState = { error: null, email: "" };

describe("admin auth actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.signOut.mockResolvedValue({ error: null });
  });

  test("redirects an admin to the dashboard after signing in", async () => {
    mocks.signInWithPassword.mockResolvedValue({
      data: { user: { id: "admin-1" } },
      error: null,
    });
    mocks.maybeSingle.mockResolvedValue({ data: { role: "MANAGER" }, error: null });

    await expect(
      login(initialState, formData(" admin@kalanara.test ", "secret")),
    ).rejects.toThrow("NEXT_REDIRECT:/admin/dashboard");

    expect(mocks.signInWithPassword).toHaveBeenCalledWith({
      email: "admin@kalanara.test",
      password: "secret",
    });
    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  test("signs a non-admin account back out and rejects the login", async () => {
    mocks.signInWithPassword.mockResolvedValue({
      data: { user: { id: "user-1" } },
      error: null,
    });
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });

    const result = await login(initialState, formData("tamu@kalanara.test", "secret"));

    expect(result).toEqual({
      error: "Akun ini tidak memiliki akses admin.",
      email: "tamu@kalanara.test",
    });
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  test("rejects a legacy row whose role is not a canonical admin role", async () => {
    mocks.signInWithPassword.mockResolvedValue({
      data: { user: { id: "user-1" } },
      error: null,
    });
    mocks.maybeSingle.mockResolvedValue({ data: { role: "GUEST" }, error: null });

    const result = await login(initialState, formData("a@b.test", "secret"));

    expect(result.error).toBe("Akun ini tidak memiliki akses admin.");
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
  });

  test("maps wrong credentials and rate limiting to readable messages", async () => {
    mocks.signInWithPassword.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "Invalid login credentials", status: 400 },
    });

    expect(await login(initialState, formData("a@b.test", "salah"))).toEqual({
      error: "Email atau password salah.",
      email: "a@b.test",
    });

    mocks.signInWithPassword.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "Request rate limit reached", status: 429 },
    });

    expect((await login(initialState, formData("a@b.test", "salah"))).error).toBe(
      "Terlalu banyak percobaan masuk. Silakan coba lagi nanti.",
    );
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  test("requires both email and password", async () => {
    const result = await login(initialState, formData("", ""));

    expect(result.error).toBe("Email dan password wajib diisi.");
    expect(mocks.signInWithPassword).not.toHaveBeenCalled();
  });

  test("reports a network failure without redirecting", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.signInWithPassword.mockRejectedValue(new Error("fetch failed"));

    const result = await login(initialState, formData("a@b.test", "secret"));

    expect(result.error).toBe("Terjadi gangguan jaringan. Periksa koneksi Anda.");
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  test("logout signs out and redirects to the login page", async () => {
    await expect(logout()).rejects.toThrow("NEXT_REDIRECT:/admin/login");
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
  });
});
