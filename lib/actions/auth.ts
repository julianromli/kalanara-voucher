"use server";

import { redirect } from "next/navigation";
import type { AuthError } from "@supabase/supabase-js";
import { normalizeAdminRole } from "@/lib/auth/admin-rbac";
import { createClient } from "@/lib/supabase/server";

export interface LoginFormState {
  error: string | null;
  email: string;
}

const GENERIC_LOGIN_ERROR = "Tidak dapat masuk. Silakan coba lagi.";
const NO_ADMIN_ACCESS_ERROR = "Akun ini tidak memiliki akses admin.";

/**
 * Map Supabase auth errors to admin-facing messages.
 */
function getAuthErrorMessage(error: Pick<AuthError, "message" | "status">) {
  if (error.status === 429) {
    return "Terlalu banyak percobaan masuk. Silakan coba lagi nanti.";
  }

  switch (error.message) {
    case "Invalid login credentials":
      return "Email atau password salah.";
    case "Email not confirmed":
      return "Silakan verifikasi alamat email Anda terlebih dahulu.";
    case "User not found":
      return "Tidak ada akun dengan email ini.";
    case "Too many requests":
      return "Terlalu banyak percobaan masuk. Silakan coba lagi nanti.";
    default:
      return error.message || "Terjadi kesalahan yang tidak terduga.";
  }
}

/**
 * Admin sign-in, used with `useActionState` on /admin/login.
 *
 * Signs in with the cookie-backed server client, then checks the `admins`
 * table. Accounts without a valid admin role are signed straight back out so
 * no half-authenticated session is left behind.
 */
export async function login(
  _previousState: LoginFormState,
  formData: FormData,
): Promise<LoginFormState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return { error: "Email dan password wajib diisi.", email };
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      return { error: getAuthErrorMessage(error), email };
    }

    if (!data.user) {
      return { error: GENERIC_LOGIN_ERROR, email };
    }

    const { data: admin, error: adminError } = await supabase
      .from("admins")
      .select("role")
      .eq("id", data.user.id)
      .maybeSingle();

    if (adminError || !normalizeAdminRole(admin?.role)) {
      await supabase.auth.signOut();
      return { error: NO_ADMIN_ACCESS_ERROR, email };
    }
  } catch (error) {
    console.error("Login error:", error);
    return {
      error: "Terjadi gangguan jaringan. Periksa koneksi Anda.",
      email,
    };
  }

  redirect("/admin/dashboard");
}

/**
 * Sign the admin out (clears the auth cookies) and return to the login page.
 */
export async function logout(): Promise<void> {
  try {
    const supabase = await createClient();
    await supabase.auth.signOut();
  } catch (error) {
    console.error("Logout error:", error);
  }

  redirect("/admin/login");
}
