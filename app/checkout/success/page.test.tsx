import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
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
    const openMock = vi.fn();
    vi.stubGlobal("open", openMock);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: "pending",
          orderId: "KSP-123",
          paymentStatus: "PENDING",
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

    render(
      <ToastProvider>
        <CheckoutSuccessPage />
      </ToastProvider>
    );

    fireEvent.click(await screen.findByRole("button", { name: "Buka Halaman Pembayaran" }));

    expect(openMock).toHaveBeenCalledWith(
      "https://app.scalev.id/order/public/secret-token",
      "_blank"
    );
    expect(screen.getByText("Scan QRIS untuk membayar")).toBeInTheDocument();
    expect(screen.getByText(/10\.000/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cek Status Lagi" })).toBeInTheDocument();
    expect(
      screen.getByText("Bayar sebelum 11.05 WIB, 12 Maret 2027")
    ).toBeInTheDocument();
    const checkStatus = screen.getByRole("button", { name: "Cek Status Lagi" });
    const openPayment = screen.getByRole("button", { name: "Buka Halaman Pembayaran" });
    expect(checkStatus).toHaveClass("bg-primary");
    expect(openPayment).toHaveClass("border");
    expect(openPayment).not.toHaveClass("bg-primary");
  });

  test("keeps the hosted payment button next to QRIS on the unpaid order details view", async () => {
    const openMock = vi.fn();
    vi.stubGlobal("open", openMock);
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
    fireEvent.click(screen.getByRole("button", { name: "Buka Halaman Pembayaran" }));
    expect(openMock).toHaveBeenCalledWith(
      "https://pay.kalanaraspa.com/o/06H4G7TT827KEZT08CKQQXH3WJ7DJW269H693DBJ",
      "_blank"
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
    const openPayment = screen.getByRole("button", { name: "Buka Halaman Pembayaran" });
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
      const openPayment = screen.getByRole("button", { name: "Buka Halaman Pembayaran" });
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
    expect(screen.getByRole("button", { name: "Buka Halaman Pembayaran" })).not.toHaveClass("bg-primary");
  });

  test("styles the order history action with the design-system primary link treatment", async () => {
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

    const history = await screen.findByRole("button", {
      name: "Lihat Riwayat Status Pemesanan",
    });
    expect(history).toHaveClass("text-primary");
    expect(history).not.toHaveClass("text-info");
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
        json: async () => ({
          status: "pending",
          orderId: "KSP-123",
          paymentStatus: "PENDING",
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
    expect(screen.getByText("Scan QRIS untuk membayar")).toBeInTheDocument();
  });

  test("shows hosted payment CTA for external payment links", async () => {
    const openMock = vi.fn();
    vi.stubGlobal("open", openMock);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          status: "pending",
          orderId: "KSP-123",
          paymentStatus: "PENDING",
          paymentLink: "https://checkout.scalev.id/pay/hosted-123",
        }),
      })
    );

    render(
      <ToastProvider>
        <CheckoutSuccessPage />
      </ToastProvider>
    );

    fireEvent.click(await screen.findByRole("button", { name: "Buka Halaman Pembayaran" }));
    expect(openMock).toHaveBeenCalledWith(
      "https://checkout.scalev.id/pay/hosted-123",
      "_blank"
    );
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
        createdAt: 1,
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
          voucher: {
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
        voucher,
        vouchers: [voucher],
        orderDetails: { customerEmail: "tri@example.com" },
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
  };

  test("paints the QR from create-payment before the first status poll returns", async () => {
    saveInitialStatus("status-session-1", seeded as never);
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));

    render(
      <ToastProvider>
        <CheckoutSuccessPage />
      </ToastProvider>
    );

    expect(screen.getByText("Scan QRIS untuk membayar")).toBeInTheDocument();
    expect(
      screen.queryByText("Memuat status pembayaran...")
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Buka Halaman Pembayaran" })
    ).toBeInTheDocument();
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
    const open = vi.fn();
    vi.stubGlobal("open", open);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => vaPayload })
    );

    render(
      <ToastProvider>
        <CheckoutSuccessPage />
      </ToastProvider>
    );

    fireEvent.click(
      await screen.findByRole("button", { name: "Buka Halaman Pembayaran" })
    );
    expect(open).toHaveBeenCalledWith(
      "https://pay.kalanaraspa.com/o/secret-token",
      "_blank"
    );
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
      await screen.findByRole("button", { name: "Buka Halaman Pembayaran" })
    ).toBeInTheDocument();
    expect(screen.queryByText("Nomor Virtual Account")).not.toBeInTheDocument();
  });
});
