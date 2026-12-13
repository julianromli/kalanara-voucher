import { render, screen } from "@testing-library/react";
import { AuthProvider, type User, useAuth } from "@/context/AuthContext";
import { AdminPermission } from "@/lib/auth/admin-rbac";

const mocks = vi.hoisted(() => ({
  logout: vi.fn(async () => {}),
  createBrowserClient: vi.fn(),
}));

vi.mock("@/lib/actions/auth", () => ({
  logout: mocks.logout,
}));

// The provider must never talk to Supabase from the browser.
vi.mock("@/lib/supabase/client", () => ({
  createClient: mocks.createBrowserClient,
}));

const manager: User = {
  id: "admin-1",
  email: "manager@kalanara.test",
  name: "Sari Manager",
  role: "MANAGER",
};

function AuthProbe() {
  const { user, isAuthenticated, hasPermission, logout } = useAuth();

  return (
    <div>
      <p data-testid="name">{user?.name ?? "none"}</p>
      <p data-testid="authenticated">{String(isAuthenticated)}</p>
      <p data-testid="crm">{String(hasPermission(AdminPermission.CRM_MANAGE))}</p>
      <p data-testid="users">
        {String(hasPermission(AdminPermission.USERS_MANAGE))}
      </p>
      <button type="button" onClick={() => void logout()}>
        Keluar
      </button>
    </div>
  );
}

describe("AuthProvider", () => {
  beforeEach(() => {
    mocks.logout.mockClear();
    mocks.createBrowserClient.mockClear();
  });

  it("exposes the server-resolved admin without a browser session lookup", () => {
    render(
      <AuthProvider user={manager}>
        <AuthProbe />
      </AuthProvider>,
    );

    expect(screen.getByTestId("name")).toHaveTextContent("Sari Manager");
    expect(screen.getByTestId("authenticated")).toHaveTextContent("true");
    expect(mocks.createBrowserClient).not.toHaveBeenCalled();
  });

  it("derives permissions from the admin role", () => {
    render(
      <AuthProvider user={manager}>
        <AuthProbe />
      </AuthProvider>,
    );

    expect(screen.getByTestId("crm")).toHaveTextContent("true");
    expect(screen.getByTestId("users")).toHaveTextContent("false");
  });

  it("treats a missing user or role as unauthenticated with no permissions", () => {
    const { rerender } = render(
      <AuthProvider user={null}>
        <AuthProbe />
      </AuthProvider>,
    );

    expect(screen.getByTestId("authenticated")).toHaveTextContent("false");
    expect(screen.getByTestId("crm")).toHaveTextContent("false");

    rerender(
      <AuthProvider user={{ ...manager, role: null }}>
        <AuthProbe />
      </AuthProvider>,
    );

    expect(screen.getByTestId("authenticated")).toHaveTextContent("false");
    expect(screen.getByTestId("crm")).toHaveTextContent("false");
  });

  it("follows a new server user after a re-render", () => {
    const { rerender } = render(
      <AuthProvider user={manager}>
        <AuthProbe />
      </AuthProvider>,
    );

    rerender(
      <AuthProvider user={{ ...manager, name: "Super", role: "SUPER_ADMIN" }}>
        <AuthProbe />
      </AuthProvider>,
    );

    expect(screen.getByTestId("name")).toHaveTextContent("Super");
    expect(screen.getByTestId("users")).toHaveTextContent("true");
  });

  it("logs out through the server action", () => {
    render(
      <AuthProvider user={manager}>
        <AuthProbe />
      </AuthProvider>,
    );

    screen.getByRole("button", { name: "Keluar" }).click();

    expect(mocks.logout).toHaveBeenCalledTimes(1);
  });

  it("throws when useAuth is used outside the provider", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(() => render(<AuthProbe />)).toThrow(
      "useAuth must be used within an AuthProvider",
    );

    consoleError.mockRestore();
  });
});
