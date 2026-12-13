import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import CheckoutSuccessPage from "@/app/checkout/success/page";
import { ToastProvider } from "@/context/ToastContext";
import {
  readInitialStatus,
  saveInitialStatus,
} from "@/lib/checkout/initial-status";
import { useCartStore } from "@/store/cart-store";

const push = vi.fn();

function unpaidOrderDetailsResponse(
  overrides: Record<string, unknown> = {}
) {
  return {
    status: "pending",
    orderId: "KSP-1796506340001-ZUASNJ",
    paymentStatus: "PENDING",
    paymentMethod: "qris",
    paymentLink:
      "https://pay.kalanaraspa.com/o/06H4G7TT827KEZT08CKQQXH3WJ7DJW269H693DBJ",
    paymentInstructions: {
      kind: "qris",
      qrString: "00020101021226DURIANPAYQRIS6304ABCD",
      amount: 10000,
    },
    orderDetails: {
      customerName: "QA Test Louis",
      customerEmail: "qa-test-louis@example.com",
      customerPhone: "081234567890",
      subtotalAmount: 200000,
      discountAmount: 190000,
      totalAmount: 10000,
      createdAt: "2026-12-05T21:32:20.000Z",
      items: [
        {
          serviceName: "Reflexology (90 menit)",
          quantity: 1,
          originalPrice: 200000,
          price: 10000,
        },
      ],
    },
    ...overrides,
  };
}

function expectPaymentPageLink(href: string) {
  const link = screen.getByRole("link", { name: "Buka Halaman Pembayaran" });
  expect(link).toHaveAttribute("href", href);
  expect(link).toHaveAttribute("target", "_blank");
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
  return link;
}

function renderPage() {
  return render(
    <ToastProvider>
      <CheckoutSuccessPage />
    </ToastProvider>
  );
}

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
}

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push,
  }),
  useSearchParams: () => ({
    get: (key: string) => {
      if (key === "order_id") return "KSP-123";
      if (key === "status_session_id") return "status-session-1";
      return null;
    },
  }),
}));

describe("CheckoutSuccessPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    push.mockReset();
    localStorage.clear();
    useCartStore.setState({ items: [], pendingCheckout: null });
  });

  test("shows QRIS instructions and payment recovery CTA while payment is pending", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () =>
          unpaidOrderDetailsResponse({
            paymentLink: "https://app.scalev.id/order/public/secret-token",
            paymentInstructions: {
              kind: "qris",
              qrString: "00020101021226TESTQRSTRING6304ABCD",
              amount: 10000,
              expiresAt: "2027-03-12T04:05:55.854402Z",
              channelCode: "XENDIT",
            },
          }),
      })
    );

    renderPage();

    expect(await screen.findByText(/Powered by/)).toBeInTheDocument();
    const openPayment = expectPaymentPageLink(
      "https://app.scalev.id/order/public/secret-token"
    );
    expect(
      screen.getByText("Bayar sebelum 11.05 WIB, 12 Maret 2027")
    ).toBeInTheDocument();
    const checkStatus = screen.getByRole("button", { name: "Cek Status Pembayaran" });
    expect(checkStatus).toHaveClass("bg-primary");
    expect(openPayment).toHaveClass("border");
    expect(openPayment).not.toHaveClass("bg-primary");
  });

  test("shows the order time in Jakarta time", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => unpaidOrderDetailsResponse(),
      })
    );

    renderPage();

    expect(await screen.findByText("6 Desember 2026, 04.32 WIB")).toBeInTheDocument();
  });

  test("copies the order ID and total from labelled icon buttons", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => unpaidOrderDetailsResponse(),
      })
    );

    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Salin Order ID" }));
    expect(await screen.findByText("Order ID disalin.")).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith("KSP-1796506340001-ZUASNJ");

    fireEvent.click(screen.getByRole("button", { name: "Salin total pembayaran" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("10000"));
  });

  test("tells the buyer when copying fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => unpaidOrderDetailsResponse(),
      })
    );

    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Salin Order ID" }));
    expect(await screen.findByText("Gagal menyalin Order ID.")).toBeInTheDocument();
  });

  test("keeps the hosted payment button next to QRIS on the unpaid order details view", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: "pending",
          orderId: "KSP-1796506340001-ZUASNJ",
          paymentStatus: "PENDING",
          paymentMethod: "qris",
          paymentLink: "https://pay.kalanaraspa.com/o/06H4G7TT827KEZT08CKQQXH3WJ7DJW269H693DBJ",
          paymentInstructions: {
            kind: "qris",
            qrString: "00020101021226DURIANPAYQRIS6304ABCD",
            amount: 10000,
          },
          orderDetails: {
            customerName: "QA Test Louis",
            customerEmail: "qa-test-louis@example.com",
            customerPhone: "081234567890",
            subtotalAmount: 200000,
            discountAmount: 190000,
            totalAmount: 10000,
            createdAt: "2026-12-05T21:32:20.000Z",
            items: [
              {
                serviceName: "Reflexology (90 menit)",
                quantity: 1,
                originalPrice: 200000,
                price: 10000,
              },
            ],
          },
        }),
      })
    );

    render(
      <ToastProvider>
        <CheckoutSuccessPage />
      </ToastProvider>
    );

    expect(await screen.findByText(/Powered by/)).toBeInTheDocument();
    expectPaymentPageLink(
      "https://pay.kalanaraspa.com/o/06H4G7TT827KEZT08CKQQXH3WJ7DJW269H693DBJ"
    );
    expect(screen.getByRole("button", { name: "Download QR Code" })).toBeInTheDocument();
  });

  test("uses design-system button hierarchy on the unpaid order details view", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => unpaidOrderDetailsResponse(),
      })
    );

    render(
      <ToastProvider>
        <CheckoutSuccessPage />
      </ToastProvider>
    );

    const checkStatus = await screen.findByRole("button", { name: "Cek Status Pembayaran" });
    const openPayment = screen.getByRole("link", { name: "Buka Halaman Pembayaran" });
    const download = screen.getByRole("button", { name: "Download QR Code" });

    expect(checkStatus).toHaveClass("bg-primary");
    expect(openPayment).toHaveClass("border");
    expect(openPayment).not.toHaveClass("bg-primary");
    expect(openPayment).not.toHaveClass("bg-info");
    expect(download).not.toHaveClass("bg-primary");
    expect(download).not.toHaveClass("bg-info");
  });

  test("shows Indonesian status and payment method labels on the unpaid order details view", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => unpaidOrderDetailsResponse({ paymentMethod: "linkaja" }),
      })
    );

    render(
      <ToastProvider>
        <CheckoutSuccessPage />
      </ToastProvider>
    );

    expect(await screen.findByText("Belum Dibayar")).toBeInTheDocument();
    expect(screen.getByText("LinkAja")).toBeInTheDocument();
    expect(screen.queryByText("Unpaid")).not.toBeInTheDocument();
    expect(screen.queryByText("linkaja")).not.toBeInTheDocument();
  });

  test("shows the QR payment deadline when expiresAt is present", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () =>
          unpaidOrderDetailsResponse({
            paymentInstructions: {
              kind: "qris",
              qrString: "00020101021226DURIANPAYQRIS6304ABCD",
              amount: 10000,
              expiresAt: "2027-12-05T22:29:00.000Z",
            },
          }),
      })
    );

    render(
      <ToastProvider>
        <CheckoutSuccessPage />
      </ToastProvider>
    );

    expect(
      await screen.findByText("Bayar sebelum 05.29 WIB, 6 Desember 2027")
    ).toBeInTheDocument();
  });

  test("hides the QR payment deadline when expiresAt is absent", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => unpaidOrderDetailsResponse(),
      })
    );

    render(
      <ToastProvider>
        <CheckoutSuccessPage />
      </ToastProvider>
    );

    expect(await screen.findByText(/Powered by/)).toBeInTheDocument();
    expect(screen.queryByText(/Bayar sebelum/)).not.toBeInTheDocument();
    expect(screen.queryByText(/sudah kedaluwarsa/)).not.toBeInTheDocument();
  });

  test("switches to expired QR copy when the deadline passes while the page is open", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2027-12-05T22:28:55.000Z"));

    try {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue({
          ok: true,
          json: async () =>
            unpaidOrderDetailsResponse({
              paymentInstructions: {
                kind: "qris",
                qrString: "00020101021226DURIANPAYQRIS6304ABCD",
                amount: 10000,
                expiresAt: "2027-12-05T22:29:00.000Z",
              },
            }),
        })
      );

      render(
        <ToastProvider>
          <CheckoutSuccessPage />
        </ToastProvider>
      );

      expect(
        await screen.findByText("Bayar sebelum 05.29 WIB, 6 Desember 2027")
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Download QR Code" })).toBeInTheDocument();
      expect(screen.getByText(/Powered by/)).toBeInTheDocument();

      await vi.advanceTimersByTimeAsync(5_000);

      expect(await screen.findByText("QR sudah kedaluwarsa")).toBeInTheDocument();
      expect(screen.queryByText(/Bayar sebelum/)).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Download QR Code" })).not.toBeInTheDocument();
      expect(screen.queryByText(/Powered by/)).not.toBeInTheDocument();

      const checkStatus = screen.getByRole("button", { name: "Cek Status Pembayaran" });
      const openPayment = screen.getByRole("link", { name: "Buka Halaman Pembayaran" });
      expect(checkStatus).toHaveClass("bg-primary");
      expect(openPayment).toHaveClass("border");
      expect(openPayment).not.toHaveClass("bg-primary");
    } finally {
      vi.useRealTimers();
    }
  });

  test("hides the QR and download action when the deadline is already past", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () =>
          unpaidOrderDetailsResponse({
            paymentInstructions: {
              kind: "qris",
              qrString: "00020101021226DURIANPAYQRIS6304ABCD",
              amount: 10000,
              expiresAt: "2020-01-01T00:00:00.000Z",
            },
          }),
      })
    );

    render(
      <ToastProvider>
        <CheckoutSuccessPage />
      </ToastProvider>
    );

    expect(await screen.findByText("QR sudah kedaluwarsa")).toBeInTheDocument();
    expect(screen.queryByText(/Bayar sebelum/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download QR Code" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Powered by/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cek Status Pembayaran" })).toHaveClass("bg-primary");
    expect(screen.getByRole("link", { name: "Buka Halaman Pembayaran" })).not.toHaveClass("bg-primary");
  });

  test("Perbarui Status refreshes in place without hiding the order", async () => {
    let resolveRefresh: ((value: unknown) => void) | undefined;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => unpaidOrderDetailsResponse(),
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRefresh = resolve;
          })
      );
    vi.stubGlobal("fetch", fetchMock);

    renderPage();

    const refresh = await screen.findByRole("button", { name: "Perbarui Status" });
    expect(refresh).toHaveClass("text-primary");
    expect(refresh).not.toHaveClass("text-info");

    fireEvent.click(refresh);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("Memuat status pembayaran...")).not.toBeInTheDocument();
    expect(screen.getByText("Belum Dibayar")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cek Status Pembayaran" })).toBeDisabled();

    resolveRefresh?.({
      ok: true,
      json: async () => unpaidOrderDetailsResponse(),
    });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Cek Status Pembayaran" })).toBeEnabled()
    );
  });

  test("downloads a PNG of the QRIS named after the order", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => unpaidOrderDetailsResponse(),
      })
    );

    render(
      <ToastProvider>
        <CheckoutSuccessPage />
      </ToastProvider>
    );

    const downloadButton = await screen.findByRole("button", { name: "Download QR Code" });

    const downloads: { href: string; filename: string }[] = [];
    const realCreateElement = document.createElement.bind(document);
    const createSpy = vi.spyOn(document, "createElement").mockImplementation((tagName, options) => {
      const element = realCreateElement(tagName, options as ElementCreationOptions);
      if (String(tagName).toLowerCase() === "a") {
        const anchor = element as HTMLAnchorElement;
        anchor.click = () => {
          downloads.push({
            href: anchor.getAttribute("href") || anchor.href,
            filename: anchor.download,
          });
        };
      }
      return element;
    });

    try {
      fireEvent.click(downloadButton);
      await waitFor(() => expect(downloads).toHaveLength(1));
      expect(downloads[0].filename).toBe("qris-KSP-1796506340001-ZUASNJ.png");
      expect(downloads[0].href).toMatch(/^data:image\/png/);
      expect(screen.queryByText(/segera tersedia/)).not.toBeInTheDocument();
    } finally {
      createSpy.mockRestore();
    }
  });

  test("hides the QR download button when no QR payload is available", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () =>
          unpaidOrderDetailsResponse({
            paymentInstructions: {
              kind: "qris",
              amount: 10000,
            },
          }),
      })
    );

    render(
      <ToastProvider>
        <CheckoutSuccessPage />
      </ToastProvider>
    );

    expect(await screen.findByText("Belum Dibayar")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download QR Code" })).not.toBeInTheDocument();
  });

  test("renders a QR image when Scalev only returns a QR image URL", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () =>
          unpaidOrderDetailsResponse({
            paymentInstructions: {
              kind: "qris",
              qrImageUrl: "https://pay.example.com/qris/order.png",
              amount: 10000,
            },
          }),
      })
    );

    render(
      <ToastProvider>
        <CheckoutSuccessPage />
      </ToastProvider>
    );

    const image = await screen.findByRole("img", { name: "Kode QRIS" });
    expect(image).toHaveAttribute("src", "https://pay.example.com/qris/order.png");
  });

  test("shows hosted payment CTA for external payment links", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () =>
          unpaidOrderDetailsResponse({
            paymentLink: "https://checkout.scalev.id/pay/hosted-123",
            paymentInstructions: undefined,
          }),
      })
    );

    renderPage();

    expect(await screen.findByText("Belum Dibayar")).toBeInTheDocument();
    expectPaymentPageLink("https://checkout.scalev.id/pay/hosted-123");
  });

  test("clears matching pending cart items after payment completes", async () => {
    useCartStore.setState({
      items: [
        {
          id: "cart-1",
          service: {
            id: "service-1",
            name: "Balinese Massage",
            description: "Relaxing treatment",
            duration: 90,
            price: 450000,
          },
        },
        {
          id: "cart-2",
          service: {
            id: "service-2",
            name: "Hot Stone Massage",
            description: "Warm and relaxing",
            duration: 120,
            price: 550000,
          },
        },
      ],
      pendingCheckout: {
        paymentOrderId: "KSP-123",
        cartItemIds: ["cart-1"],
      },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: "completed",
          orderId: "KSP-123",
          paymentStatus: "COMPLETED",
          orderDetails: unpaidOrderDetailsResponse().orderDetails,
          vouchers: [{
            voucherCode: "KSPV-001",
            paymentOrderId: "KSP-123",
            recipientName: "Penerima",
            recipientEmail: null,
            recipientPhone: "",
            senderName: "Faiz",
            senderMessage: "Selamat menikmati",
            serviceName: "Balinese Massage",
            serviceDuration: 90,
            amount: 450000,
            expiryDate: "2026-03-12T04:05:55.854402Z",
            deliveryMethod: "WHATSAPP",
            sendTo: "PURCHASER",
            whatsappLink: "https://wa.me/6281234567890?text=Voucher",
          }],
        }),
      })
    );

    render(
      <ToastProvider>
        <CheckoutSuccessPage />
      </ToastProvider>
    );

    expect(
      await screen.findByText(
        "Voucher tidak dikirim lewat email. Simpan PDF-nya atau kirim lewat WhatsApp."
      )
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Kirim lewat WhatsApp" })).toHaveAttribute(
      "href",
      "https://wa.me/6281234567890?text=Voucher"
    );
    expect(screen.getByRole("button", { name: "Download PDF" })).toBeInTheDocument();
    expect(screen.getByText("12 Maret 2026")).toBeInTheDocument();

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith("/api/orders/public-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({
          orderId: "KSP-123",
          statusSessionId: "status-session-1",
        }),
        signal: expect.any(AbortSignal),
      });
    });

    await waitFor(() => {
      expect(useCartStore.getState().items.map((item) => item.id)).toEqual(["cart-2"]);
      expect(useCartStore.getState().pendingCheckout).toBeNull();
    });
  });

  describe("WhatsApp handoff", () => {
    const giftVoucher = {
      voucherCode: "KSPV-002",
      paymentOrderId: "KSP-123",
      recipientName: "Dias",
      recipientEmail: "dias@example.com",
      recipientPhone: "081234567890",
      senderName: "Tri",
      senderMessage: null,
      serviceName: "Balinese Massage",
      serviceDuration: 60,
      amount: 450000,
      expiryDate: "2027-03-12T04:05:55.854402Z",
      deliveryMethod: "BOTH",
      sendTo: "RECIPIENT",
      emailStatus: "SENT",
    };
    const completed = (voucher: Record<string, unknown>) => ({
      ok: true,
      json: async () => ({
        status: "completed",
        orderId: "KSP-123",
        paymentStatus: "COMPLETED",
        vouchers: [voucher],
        orderDetails: {
          ...unpaidOrderDetailsResponse().orderDetails,
          customerEmail: "tri@example.com",
        },
      }),
    });

    test("says where the email went and offers the saved wa.me link as a tap", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(
          completed({ ...giftVoucher, whatsappLink: "https://wa.me/6281234567890?text=Halo" })
        )
      );

      render(
        <ToastProvider>
          <CheckoutSuccessPage />
        </ToastProvider>
      );

      expect(
        await screen.findByText("Voucher dikirim ke email dias@example.com.")
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          "WhatsApp tidak terkirim otomatis. Tap tombol di bawah untuk mengirim voucher ke Dias dari WhatsApp kamu."
        )
      ).toBeInTheDocument();
      const link = screen.getByRole("link", { name: "Kirim lewat WhatsApp" });
      expect(link).toHaveAttribute("href", "https://wa.me/6281234567890?text=Halo");
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
      expect(link.className).toContain("min-h-11");
      expect(screen.queryByText(/dikirim ke email dan WhatsApp/)).not.toBeInTheDocument();
    });

    test("keeps polling briefly until the WhatsApp link is saved", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(completed(giftVoucher))
        .mockResolvedValue(
          completed({ ...giftVoucher, whatsappLink: "https://wa.me/6281234567890?text=Halo" })
        );
      vi.stubGlobal("fetch", fetchMock);

      render(
        <ToastProvider>
          <CheckoutSuccessPage />
        </ToastProvider>
      );

      expect(
        await screen.findByText("Link WhatsApp belum siap. Cek lagi sebentar.")
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Cek lagi" })).toBeInTheDocument();
      expect(
        await screen.findByRole("link", { name: "Kirim lewat WhatsApp" }, { timeout: 4000 })
      ).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    test("email-only vouchers show no WhatsApp action and stop polling", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValue(completed({ ...giftVoucher, deliveryMethod: "EMAIL" }));
      vi.stubGlobal("fetch", fetchMock);

      render(
        <ToastProvider>
          <CheckoutSuccessPage />
        </ToastProvider>
      );

      expect(
        await screen.findByText("Voucher dikirim ke email dias@example.com.")
      ).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Kirim lewat WhatsApp" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Cek lagi" })).not.toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    test("an email still pending after polling stops offers Cek lagi", async () => {
      const pending = completed({ ...giftVoucher, deliveryMethod: "EMAIL", emailStatus: "PENDING" });
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(pending)
        .mockResolvedValueOnce(pending)
        .mockResolvedValueOnce(pending)
        .mockResolvedValueOnce(pending)
        .mockResolvedValueOnce(pending)
        .mockResolvedValue(completed({ ...giftVoucher, deliveryMethod: "EMAIL", emailStatus: "SENT" }));
      vi.stubGlobal("fetch", fetchMock);
      vi.useFakeTimers({ shouldAdvanceTime: true });

      try {
        render(
          <ToastProvider>
            <CheckoutSuccessPage />
          </ToastProvider>
        );

        expect(
          await screen.findByText("Voucher sedang dikirim ke email dias@example.com.")
        ).toBeInTheDocument();
        await vi.advanceTimersByTimeAsync(2500 * 5);
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5));
        const checkAgain = screen.getByRole("button", { name: "Cek lagi" });
        fireEvent.click(checkAgain);
        expect(
          await screen.findByText("Voucher dikirim ke email dias@example.com.")
        ).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Cek lagi" })).not.toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });

    test("does not claim the email went out until the outbox says so", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(
          completed({ ...giftVoucher, deliveryMethod: "EMAIL", emailStatus: "FAILED" })
        )
      );

      render(
        <ToastProvider>
          <CheckoutSuccessPage />
        </ToastProvider>
      );

      expect(
        await screen.findByText(
          "Voucher belum terkirim ke email dias@example.com. Download PDF-nya di bawah dulu."
        )
      ).toBeInTheDocument();
      expect(screen.queryByText(/Voucher dikirim ke email/)).not.toBeInTheDocument();
    });
  });
});

describe("CheckoutSuccessPage initial status handoff", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    push.mockReset();
    localStorage.clear();
    sessionStorage.clear();
    useCartStore.setState({ items: [], pendingCheckout: null });
  });

  const seeded = {
    status: "pending",
    orderId: "KSP-123",
    paymentStatus: "PENDING",
    paymentMethod: "qris",
    paymentLink: "https://app.scalev.id/order/public/secret-token",
    paymentInstructions: {
      kind: "qris",
      qrString: "00020101021226TESTQRSTRING6304ABCD",
      amount: 10000,
      expiresAt: "2027-03-12T04:05:55.854402Z",
      channelCode: "DURIANPAY",
    },
    orderDetails: unpaidOrderDetailsResponse().orderDetails,
  };

  test("paints the QR from create-payment before the first status poll returns", async () => {
    saveInitialStatus("status-session-1", seeded as never);
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));

    render(
      <ToastProvider>
        <CheckoutSuccessPage />
      </ToastProvider>
    );

    expect(screen.getByText(/Powered by/)).toBeInTheDocument();
    expect(
      screen.queryByText("Memuat status pembayaran...")
    ).not.toBeInTheDocument();
    expectPaymentPageLink("https://app.scalev.id/order/public/secret-token");
  });

  test("still confirms with the server and drops the handoff once it answers", async () => {
    saveInitialStatus("status-session-1", seeded as never);
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => seeded,
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <ToastProvider>
        <CheckoutSuccessPage />
      </ToastProvider>
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() =>
      expect(readInitialStatus("status-session-1", "KSP-123")).toBeNull()
    );
  });

  test("shows the loading screen when nothing was handed over", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));

    render(
      <ToastProvider>
        <CheckoutSuccessPage />
      </ToastProvider>
    );

    expect(
      screen.getByText("Memuat status pembayaran...")
    ).toBeInTheDocument();
  });
});


describe("CheckoutSuccessPage virtual account", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    push.mockReset();
    localStorage.clear();
    useCartStore.setState({ items: [], pendingCheckout: null });
  });

  const vaPayload = {
    status: "pending",
    orderId: "KSP-123",
    paymentStatus: "PENDING",
    paymentMethod: "va_bca",
    paymentLink: "https://pay.kalanaraspa.com/o/secret-token",
    paymentInstructions: {
      kind: "va",
      vaNumber: "8277012345678901",
      bankCode: "BCA",
      vaName: "NAIM RAGA NUSANTARA",
      amount: 450000,
      expiresAt: "2027-03-12T04:05:55.854402Z",
    },
    orderDetails: {
      customerName: "QA Test",
      customerEmail: "qa@example.com",
      customerPhone: "081234567890",
      subtotalAmount: 450000,
      discountAmount: 0,
      totalAmount: 450000,
      createdAt: "2026-12-05T21:32:20.000Z",
      items: [{ serviceName: "Reflexology", quantity: 1, price: 450000 }],
    },
  };

  test("shows the bank, the virtual account number and a copy action", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => vaPayload })
    );

    render(
      <ToastProvider>
        <CheckoutSuccessPage />
      </ToastProvider>
    );

    expect(await screen.findByText("Nomor Virtual Account")).toBeInTheDocument();
    expect(screen.getByText("Bank BCA")).toBeInTheDocument();
    expect(screen.getByText("8277012345678901")).toBeInTheDocument();
    expect(screen.getByText("NAIM RAGA NUSANTARA")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Salin nomor virtual account" })
    );
    expect(writeText).toHaveBeenCalledWith("8277012345678901");
    expect(screen.queryByText("Scan QRIS untuk membayar")).not.toBeInTheDocument();
  });

  test("keeps the Scalev payment link next to the virtual account", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => vaPayload })
    );

    render(
      <ToastProvider>
        <CheckoutSuccessPage />
      </ToastProvider>
    );

    expect(await screen.findByText("Nomor Virtual Account")).toBeInTheDocument();
    expectPaymentPageLink("https://pay.kalanaraspa.com/o/secret-token");
  });

  test("without a number yet it keeps only the payment link", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ ...vaPayload, paymentInstructions: undefined }),
      })
    );

    render(
      <ToastProvider>
        <CheckoutSuccessPage />
      </ToastProvider>
    );

    expect(
      await screen.findByRole("link", { name: "Buka Halaman Pembayaran" })
    ).toBeInTheDocument();
    expect(screen.queryByText("Nomor Virtual Account")).not.toBeInTheDocument();
  });
});

describe("CheckoutSuccessPage polling", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    push.mockReset();
    localStorage.clear();
    sessionStorage.clear();
    useCartStore.setState({ items: [], pendingCheckout: null });
    setVisibility("visible");
  });

  afterEach(() => {
    vi.useRealTimers();
    setVisibility("visible");
  });

  const pendingResponse = (overrides: Record<string, unknown> = {}) => ({
    ok: true,
    json: async () => unpaidOrderDetailsResponse(overrides),
  });

  test("backs off from 2.5s to 5s to 10s while the payment stays pending", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-05T21:40:00.000Z"));
    const fetchMock = vi.fn().mockResolvedValue(pendingResponse());
    vi.stubGlobal("fetch", fetchMock);

    renderPage();
    expect(await screen.findByText("Belum Dibayar")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // First minute: every 2.5s.
    await vi.advanceTimersByTimeAsync(2500);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(60_000 - 2500);
    const afterFirstMinute = fetchMock.mock.calls.length;
    expect(afterFirstMinute).toBeGreaterThanOrEqual(24);
    expect(afterFirstMinute).toBeLessThanOrEqual(26);

    // Up to five minutes: every 5s.
    await vi.advanceTimersByTimeAsync(60_000);
    const fiveSecondPolls = fetchMock.mock.calls.length - afterFirstMinute;
    expect(fiveSecondPolls).toBeGreaterThanOrEqual(11);
    expect(fiveSecondPolls).toBeLessThanOrEqual(13);

    // After five minutes: every 10s.
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    const beforeSlowPolls = fetchMock.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    const slowPolls = fetchMock.mock.calls.length - beforeSlowPolls;
    expect(slowPolls).toBeGreaterThanOrEqual(5);
    expect(slowPolls).toBeLessThanOrEqual(7);
  });

  test("stops at the payment deadline, says so, and Cek lagi starts again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-05T21:40:00.000Z"));
    const fetchMock = vi.fn().mockResolvedValue(
      pendingResponse({
        paymentInstructions: {
          kind: "qris",
          qrString: "00020101021226DURIANPAYQRIS6304ABCD",
          amount: 10000,
          // One minute away; polling allows a two-minute grace on top.
          expiresAt: "2026-12-05T21:41:00.000Z",
        },
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    renderPage();
    expect(await screen.findByText("Belum Dibayar")).toBeInTheDocument();
    expect(
      screen.queryByText(/Kami belum menerima konfirmasi pembayaran/)
    ).not.toBeInTheDocument();

    await vi.advanceTimersByTimeAsync(3 * 60_000 + 10_000);
    expect(
      await screen.findByText(/Kami belum menerima konfirmasi pembayaran/)
    ).toBeInTheDocument();
    const callsWhenStopped = fetchMock.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(callsWhenStopped);

    fireEvent.click(screen.getByRole("button", { name: "Cek lagi" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(callsWhenStopped + 1));
    expect(screen.queryByText("Memuat status pembayaran...")).not.toBeInTheDocument();
    expect(screen.getByText("Belum Dibayar")).toBeInTheDocument();
  });

  test("gives up after 30 minutes when there is no payment deadline", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-05T21:40:00.000Z"));
    const fetchMock = vi.fn().mockResolvedValue(pendingResponse());
    vi.stubGlobal("fetch", fetchMock);

    renderPage();
    expect(await screen.findByText("Belum Dibayar")).toBeInTheDocument();

    await vi.advanceTimersByTimeAsync(29 * 60_000);
    expect(
      screen.queryByText(/Kami belum menerima konfirmasi pembayaran/)
    ).not.toBeInTheDocument();

    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(
      await screen.findByText(/Kami belum menerima konfirmasi pembayaran/)
    ).toBeInTheDocument();
  });

  test("pauses while the tab is hidden and checks at once when it is back", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = vi.fn().mockResolvedValue(pendingResponse());
    vi.stubGlobal("fetch", fetchMock);

    renderPage();
    expect(await screen.findByText("Belum Dibayar")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    setVisibility("hidden");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    setVisibility("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    // Polling carries on from there.
    await vi.advanceTimersByTimeAsync(2500);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  test("checks at once when the window regains focus", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(pendingResponse())
      .mockResolvedValue({
        ok: true,
        json: async () => ({
          ...unpaidOrderDetailsResponse(),
          status: "failed",
          paymentStatus: "FAILED",
          message: "Pembayaran tidak berhasil diproses.",
        }),
      });
    vi.stubGlobal("fetch", fetchMock);

    renderPage();
    expect(await screen.findByText("Belum Dibayar")).toBeInTheDocument();

    window.dispatchEvent(new Event("focus"));
    expect(await screen.findByText("Pembayaran Tidak Berhasil")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // A final status ends polling.
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test("aborts the in-flight status request on unmount", async () => {
    let signal: AbortSignal | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init: RequestInit) => {
        signal = init.signal ?? undefined;
        return new Promise(() => {});
      })
    );

    const { unmount } = renderPage();
    await waitFor(() => expect(signal).toBeDefined());
    expect(signal?.aborted).toBe(false);

    unmount();
    expect(signal?.aborted).toBe(true);
  });
});
