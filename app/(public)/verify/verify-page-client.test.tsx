import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  VerifyPageClient,
  VOUCHER_CODE_PLACEHOLDER,
} from "@/app/(public)/verify/verify-page-client";

vi.mock("@/components/qr-scanner", () => ({
  default: ({ onScan }: { onScan: (code: string) => void }) => (
    <div>
      <button onClick={() => onScan("voucher-a")}>Scan A</button>
      <button onClick={() => onScan("voucher-b")}>Scan B</button>
    </div>
  ),
}));

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });

  return { promise, resolve, reject };
}

function voucherResponse(code: string, serviceName: string) {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      found: true,
      voucher: {
        id: `voucher-${code}`,
        code,
        recipientName: "Faiz",
        expiryDate: "2026-12-31T00:00:00.000Z",
        isRedeemed: false,
        amount: 450000,
        service: {
          name: serviceName,
          duration: 90,
          image: "https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=200&q=80",
        },
      },
    }),
  } as Response;
}

describe("VerifyPageClient", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  test("renders the server lookup for the initial code without fetching", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    render(
      <VerifyPageClient
        initialCode="KSP-2026-ABCDEFGH"
        initialResult={{
          code: "KSP-2026-ABCDEFGH",
          found: true,
          voucher: {
            code: "KSP-2026-ABCDEFGH",
            recipientName: "Faiz",
            expiryDate: "2026-12-31T00:00:00.000Z",
            isRedeemed: false,
            amount: 450000,
            service: {
              name: "Relaxing Massage",
              duration: 90,
              image: "https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=200&q=80",
            },
          },
        }}
      />
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText("Relaxing Massage")).toBeInTheDocument();
    expect(screen.getByText("Faiz")).toBeInTheDocument();
    expect(screen.getByText("31 Desember 2026")).toBeInTheDocument();
    expect(screen.getByLabelText("Kode voucher")).toHaveValue("KSP-2026-ABCDEFGH");
  });

  const bundle = {
    code: "KSP-2026-ABCDEFGH",
    recipientName: "Faiz",
    expiryDate: "2999-12-31T00:00:00.000Z",
    isRedeemed: false,
    amount: 900000,
    service: { name: "Trio Relax", duration: 240, image: "" },
    status: "ACTIVE" as const,
    sessions: [
      { position: 2, name: "Body Scrub", duration: 60, redeemed: false },
      { position: 1, name: "Hot Stone", duration: 90, redeemed: true },
      { position: 3, name: "Facial", duration: 90, redeemed: false },
    ],
  };

  test("lists the sessions of a bundle in order with their progress", () => {
    render(
      <VerifyPageClient initialResult={{ code: bundle.code, found: true, voucher: bundle }} />
    );

    expect(screen.getByText("Voucher Aktif")).toBeInTheDocument();
    expect(screen.getByText("1/3 sesi terpakai")).toBeInTheDocument();
    const items = screen.getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("1. Hot Stone");
    expect(items[0]).toHaveTextContent("Sudah dipakai");
    expect(items[1]).toHaveTextContent("Belum dipakai");
  });

  test("shows a voided voucher as cancelled", () => {
    render(
      <VerifyPageClient
        initialResult={{ code: bundle.code, found: true, voucher: { ...bundle, status: "VOIDED" } }}
      />
    );

    expect(screen.getByText("Voucher Dibatalkan")).toBeInTheDocument();
    expect(screen.getByText(/tidak bisa dipakai/)).toBeInTheDocument();
    expect(screen.getAllByText("Tidak berlaku")).toHaveLength(2);
  });

  test("hides the session list for a single treatment", () => {
    render(
      <VerifyPageClient
        initialResult={{
          code: bundle.code,
          found: true,
          voucher: { ...bundle, sessions: bundle.sessions.slice(0, 1) },
        }}
      />
    );

    expect(screen.queryByText("Isi paket")).not.toBeInTheDocument();
  });

  test("fetches the typed code from the public lookup", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(voucherResponse("KSP-2026-ABCDEFGH", "Relaxing Massage"))
    );

    render(<VerifyPageClient />);
    await user.type(screen.getByLabelText("Kode voucher"), "ksp-2026-abcdefgh");
    await user.click(screen.getByRole("button", { name: "Cek" }));

    expect(fetch).toHaveBeenCalledWith(
      "/api/vouchers/public-lookup?code=KSP-2026-ABCDEFGH",
      expect.objectContaining({
        cache: "no-store",
        signal: expect.any(AbortSignal),
      })
    );
    expect(await screen.findByText("Relaxing Massage")).toBeInTheDocument();
  });

  test("keeps the previous result visible while the next search is pending", async () => {
    const user = userEvent.setup();
    const request = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(request.promise));

    render(
      <VerifyPageClient
        initialCode="KSP-2026-AAAAAAAA"
        initialResult={{ code: "KSP-2026-AAAAAAAA", found: false }}
      />
    );
    const input = screen.getByLabelText("Kode voucher");
    await user.clear(input);
    await user.type(input, "KSP-2026-BBBBBBBB");
    await user.click(screen.getByRole("button", { name: "Cek" }));

    // Still showing the old miss, for the code that was searched, not the live input.
    expect(screen.getByText("Voucher Tidak Ditemukan")).toBeInTheDocument();
    expect(screen.getByText("KSP-2026-AAAAAAAA")).toBeInTheDocument();

    await act(async () => {
      request.resolve({ ok: false, status: 404 } as Response);
      await request.promise;
    });
    expect(await screen.findByText("KSP-2026-BBBBBBBB", { selector: "span" })).toBeInTheDocument();
  });

  test.each([
    ["the older request resolves first", "a-first"],
    ["the newer request resolves first", "b-first"],
  ])("keeps request B as the result when %s", async (_label, resolutionOrder) => {
    const user = userEvent.setup();
    const requestA = deferred<Response>();
    const requestB = deferred<Response>();
    const fetchMock = vi
      .fn()
      .mockReturnValueOnce(requestA.promise)
      .mockReturnValueOnce(requestB.promise);
    vi.stubGlobal("fetch", fetchMock);

    render(<VerifyPageClient />);
    await user.click(screen.getByRole("button", { name: "Scan QR Code" }));
    await user.click(await screen.findByRole("button", { name: "Scan A" }));
    await user.click(screen.getByRole("button", { name: "Scan B" }));

    if (resolutionOrder === "a-first") {
      await act(async () => {
        requestA.resolve(voucherResponse("VOUCHER-A", "Perawatan A"));
        await requestA.promise;
      });
      expect(screen.queryByText("Perawatan A")).not.toBeInTheDocument();
      await act(async () => {
        requestB.resolve(voucherResponse("VOUCHER-B", "Perawatan B"));
        await requestB.promise;
      });
    } else {
      await act(async () => {
        requestB.resolve(voucherResponse("VOUCHER-B", "Perawatan B"));
        await requestB.promise;
      });
      expect(await screen.findByText("Perawatan B")).toBeInTheDocument();
      await act(async () => {
        requestA.resolve(voucherResponse("VOUCHER-A", "Perawatan A"));
        await requestA.promise;
      });
    }

    expect(await screen.findByText("Perawatan B")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText("Perawatan A")).not.toBeInTheDocument();
    });
  });

  test("aborts the replaced request and does not let its finally clear newer loading", async () => {
    const user = userEvent.setup();
    const requestA = deferred<Response>();
    const requestB = deferred<Response>();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fetchMock = vi
      .fn()
      .mockReturnValueOnce(requestA.promise)
      .mockReturnValueOnce(requestB.promise);
    vi.stubGlobal("fetch", fetchMock);

    render(<VerifyPageClient />);
    await user.click(screen.getByRole("button", { name: "Scan QR Code" }));
    await user.click(await screen.findByRole("button", { name: "Scan A" }));
    const firstSignal = fetchMock.mock.calls[0]?.[1]?.signal as AbortSignal;
    expect(firstSignal.aborted).toBe(false);

    await user.click(screen.getByRole("button", { name: "Scan B" }));
    expect(firstSignal.aborted).toBe(true);

    await act(async () => {
      requestA.reject(new DOMException("Aborted", "AbortError"));
      await requestA.promise.catch(() => undefined);
    });
    await user.click(screen.getByRole("button", { name: "Ketik Kode" }));
    expect(screen.getByRole("button", { name: "..." })).toBeDisabled();
    expect(screen.queryByText("Voucher Tidak Ditemukan")).not.toBeInTheDocument();
    expect(consoleError).not.toHaveBeenCalled();

    await act(async () => {
      requestB.resolve(voucherResponse("VOUCHER-B", "Perawatan B"));
      await requestB.promise;
    });
    expect(await screen.findByText("Perawatan B")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cek" })).toBeEnabled();
  });

  test("preserves not-found behavior for a 404 response", async () => {
    const user = userEvent.setup();
    const request = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(request.promise));

    render(<VerifyPageClient />);
    await user.type(screen.getByLabelText("Kode voucher"), "missing-code");
    await user.click(screen.getByRole("button", { name: "Cek" }));
    await act(async () => {
      request.resolve({ ok: false, status: 404 } as Response);
      await request.promise;
    });

    expect(await screen.findByText("Voucher Tidak Ditemukan")).toBeInTheDocument();
    expect(screen.getByText("MISSING-CODE", { selector: "span" })).toBeInTheDocument();
  });

  test("preserves not-found behavior and logging for a network failure", async () => {
    const user = userEvent.setup();
    const request = deferred<Response>();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(request.promise));

    render(<VerifyPageClient />);
    await user.type(
      screen.getByPlaceholderText(VOUCHER_CODE_PLACEHOLDER),
      "network-error"
    );
    await user.click(screen.getByRole("button", { name: "Cek" }));
    const failure = new Error("Network unavailable");
    await act(async () => {
      request.reject(failure);
      await request.promise.catch(() => undefined);
    });

    expect(await screen.findByText("Voucher Tidak Ditemukan")).toBeInTheDocument();
    expect(consoleError).toHaveBeenCalledWith("Voucher verification failed:", failure);
  });

  test("aborts the active request on unmount without logging or rendering not-found", async () => {
    const request = deferred<Response>();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fetchMock = vi.fn().mockReturnValue(request.promise);
    vi.stubGlobal("fetch", fetchMock);

    const user = userEvent.setup();
    const { unmount } = render(<VerifyPageClient />);
    await user.type(screen.getByLabelText("Kode voucher"), "pending-code");
    await user.click(screen.getByRole("button", { name: "Cek" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const signal = fetchMock.mock.calls[0]?.[1]?.signal as AbortSignal;

    unmount();

    expect(signal.aborted).toBe(true);
    await act(async () => {
      request.reject(new DOMException("Aborted", "AbortError"));
      await request.promise.catch(() => undefined);
    });
    expect(consoleError).not.toHaveBeenCalled();
  });

  test("shows a short normal-case placeholder and keeps Cek disabled until a code is entered", () => {
    render(<VerifyPageClient />);

    const input = screen.getByLabelText("Kode voucher");
    expect(input).toHaveAttribute("placeholder", VOUCHER_CODE_PLACEHOLDER);
    expect(input).toHaveClass("placeholder:normal-case", "placeholder:font-sans", "h-11");
    expect(screen.getByRole("button", { name: "Cek" })).toBeDisabled();
  });
});
