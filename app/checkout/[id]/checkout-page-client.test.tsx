import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { CheckoutPageClient } from "@/app/checkout/[id]/checkout-page-client";
import { ToastProvider } from "@/context/ToastContext";
import type { ScalevCheckoutConfig } from "@/lib/scalev/types";
import { ServiceCategory } from "@/lib/types";

const push = vi.fn();
const back = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push,
    back,
  }),
}));

const service = {
  id: "service-1",
  name: "Balinese Massage",
  description: "Relaxing treatment",
  duration: 90,
  price: 450000,
  category: ServiceCategory.MASSAGE,
  image: "https://example.com/service.jpg",
};

const initialPaymentConfig: ScalevCheckoutConfig = {
  availability: "available",
  storeUniqueId: "store-123",
  paymentNotice: undefined,
  paymentOptions: [{ code: "qris", label: "QRIS" }],
};

function renderCheckout(
  paymentConfig: ScalevCheckoutConfig = initialPaymentConfig
) {
  render(
    <ToastProvider>
      <CheckoutPageClient
        service={service}
        initialPaymentConfig={paymentConfig}
      />
    </ToastProvider>
  );
}

describe("CheckoutPageClient", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    push.mockReset();
    back.mockReset();
  });

  function fillBuyer() {
    fireEvent.change(screen.getByPlaceholderText("Nama kamu"), { target: { value: "Faiz" } });
    fireEvent.change(screen.getByPlaceholderText("nama@email.com"), { target: { value: "faiz@example.com" } });
    fireEvent.change(screen.getByPlaceholderText("+62 812 3456 7890"), { target: { value: "0812 7777 1111" } });
  }

  test("blocks an invalid phone, an overlong name and an overlong hidden message", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderCheckout();
    fillBuyer();
    fireEvent.change(screen.getByPlaceholderText("+62 812 3456 7890"), { target: { value: "0812" } });
    fireEvent.change(screen.getByPlaceholderText("Nama penerima voucher"), { target: { value: "a".repeat(121) } });
    fireEvent.click(screen.getByRole("button", { name: "Tambah ucapan" }));
    fireEvent.change(screen.getByLabelText("Pesan untuk penerima"), { target: { value: "a".repeat(1001) } });
    fireEvent.click(screen.getByRole("button", { name: "Tutup ucapan" }));

    fireEvent.click(screen.getAllByRole("button", { name: "Lanjut ke Pembayaran" })[0]);

    expect(await screen.findByText("Pesan maksimal 1000 karakter")).toBeInTheDocument();
    expect(screen.getByLabelText("Pesan untuk penerima")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Nama maksimal 120 karakter")).toBeInTheDocument();
    expect(screen.getByText("Gunakan format 08xxxxxxxx atau +62xxxxxxxx")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("renders preloaded payment options without a mount-time request", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    renderCheckout();

    expect(screen.getByText("Selesaikan Pembelian")).toBeInTheDocument();
    expect(screen.getByText("Ringkasan Pesanan")).toBeInTheDocument();
    expect(screen.getByText("QRIS")).toBeInTheDocument();
    expect(screen.queryByText("Sedang menyiapkan metode pembayaran...")).not.toBeInTheDocument();
    expect(screen.queryByText("Memproses Pembayaran...")).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("labels configured fallback payment options for the customer", () => {
    renderCheckout({
      ...initialPaymentConfig,
      availability: "fallback",
      paymentNotice:
        "Metode pembayaran dari provider belum dapat dimuat. Pilihan konfigurasi cadangan ditampilkan dan akan diperiksa kembali saat kamu melanjutkan pembayaran.",
    });

    expect(
      screen.getByText(/Pilihan konfigurasi cadangan ditampilkan/)
    ).toBeInTheDocument();
    screen
      .getAllByRole("button", { name: "Lanjut ke Pembayaran" })
      .forEach((button) => expect(button).toBeEnabled());
  });

  test("shows loading and requests payment options when retrying an empty preload", async () => {
    let resolveRetry:
      | ((response: {
          ok: boolean;
          json: () => Promise<{
            success: boolean;
            config: ScalevCheckoutConfig;
          }>;
        }) => void)
      | undefined;
    const fetchMock = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveRetry = resolve;
        })
    );
    vi.stubGlobal("fetch", fetchMock);

    renderCheckout({
      availability: "unavailable",
      storeUniqueId: "store-123",
      paymentOptions: [],
    });

    expect(
      screen.getByText("Metode pembayaran sedang tidak tersedia.")
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Coba Muat Ulang" }));

    expect(
      screen.getByText("Sedang menyiapkan metode pembayaran...")
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Coba Muat Ulang" })
    ).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/scalev/payment-options", {
      cache: "no-store",
    });

    resolveRetry?.({
      ok: true,
      json: async () => ({
        success: true,
        config: initialPaymentConfig,
      }),
    });

    expect(await screen.findByText("QRIS")).toBeInTheDocument();
  });

  test("preserves explicit retry after a failed payment-options request", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ success: false }),
    });
    vi.stubGlobal("fetch", fetchMock);

    renderCheckout({
      availability: "unavailable",
      storeUniqueId: "store-123",
      paymentOptions: [],
    });

    fireEvent.click(screen.getByRole("button", { name: "Coba Muat Ulang" }));

    expect(
      await screen.findByText("Gagal memuat metode pembayaran. Coba muat ulang.")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Coba Muat Ulang" })
    ).toBeEnabled();
  });

  test("shows conditional recipient contact fields based on sendTo and delivery method", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    renderCheckout();

    expect(screen.getByText("QRIS")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Untuk saya" })).toBeChecked();
    expect(screen.queryByText("WhatsApp penerima")).not.toBeInTheDocument();
    expect(screen.queryByText("Email penerima")).not.toBeInTheDocument();
    expect(document.querySelector('img[src="/payment/qris.svg"]')).not.toBeNull();

    expect(
      screen.getByRole("checkbox", { name: "Siapkan juga pesan WhatsApp" })
    ).not.toBeChecked();
    expect(
      screen.getByText(
        "Voucher akan dikirim ke email kamu setelah pembayaran berhasil."
      )
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "Untuk orang lain" }));

    expect(await screen.findByText("Email penerima")).toBeInTheDocument();
    expect(screen.queryByText("WhatsApp penerima")).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("checkbox", { name: "Siapkan juga pesan WhatsApp" })
    );

    expect(await screen.findByText("WhatsApp penerima")).toBeInTheDocument();
    expect(screen.getByText("Email penerima")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "Untuk saya" }));

    await waitFor(() => {
      expect(screen.queryByText("Email penerima")).not.toBeInTheDocument();
      expect(screen.queryByText("WhatsApp penerima")).not.toBeInTheDocument();
      expect(
        screen.getByText(
          "Voucher akan dikirim ke email kamu setelah pembayaran berhasil. Setelah bayar, kamu bisa kirim pesan WhatsApp-nya dengan satu tap."
        )
      ).toBeInTheDocument();
    });
  });

  test("associates checkout labels, descriptions, radio cards, and keyboard controls", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn());

    renderCheckout({
      availability: "available",
      storeUniqueId: "store-123",
      paymentOptions: [
        { code: "qris", label: "QRIS" },
        { code: "va", label: "Virtual Account", subMethods: ["BCA", "BNI"] },
      ],
    });

    expect(screen.getByLabelText("Nama di voucher")).toHaveAttribute(
      "id",
      "checkout-recipient-name"
    );
    fireEvent.click(screen.getByRole("button", { name: "Tambah ucapan" }));
    expect(screen.getByLabelText("Pesan untuk penerima")).toHaveAttribute(
      "id",
      "checkout-sender-message"
    );
    fireEvent.click(screen.getByRole("radio", { name: "Untuk orang lain" }));
    expect(screen.getByLabelText("Email penerima")).toHaveAttribute(
      "id",
      "checkout-recipient-email"
    );
    expect(screen.getByLabelText("Nama Lengkap")).toHaveAttribute(
      "id",
      "checkout-customer-name"
    );
    expect(screen.getByLabelText("Email", { selector: "#checkout-customer-email" })).toHaveAttribute(
      "id",
      "checkout-customer-email"
    );
    expect(screen.getByLabelText("WhatsApp", { selector: "#checkout-customer-phone" })).toHaveAttribute(
      "id",
      "checkout-customer-phone"
    );

    const recipientName = screen.getByLabelText("Nama penerima");
    expect(recipientName).toHaveAttribute(
      "aria-describedby",
      "checkout-recipient-name-help"
    );
    expect(document.getElementById("checkout-recipient-name-help")).toHaveTextContent(
      "Nama ini akan tercetak di voucher."
    );
    const ids = Array.from(document.querySelectorAll("[id]"), (element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const label of document.querySelectorAll("label")) {
      expect(label.htmlFor).not.toBe("");
      expect(document.getElementById(label.htmlFor)).not.toBeNull();
    }
    for (const control of document.querySelectorAll("[aria-describedby]")) {
      for (const descriptionId of control.getAttribute("aria-describedby")!.split(" ")) {
        expect(document.getElementById(descriptionId)).not.toBeNull();
      }
    }
    for (const radio of document.querySelectorAll('input[type="radio"].sr-only')) {
      expect(radio.closest("label")?.className).toMatch(
        /\bfocus(?:-visible|-within)?:/
      );
    }

    const sendToPurchaser = screen.getByRole("radio", { name: "Untuk saya" });
    const sendToCard = sendToPurchaser.closest("label");
    expect(sendToPurchaser).toHaveAttribute("id", "checkout-send-to-PURCHASER");
    expect(sendToCard).toHaveAttribute("for", "checkout-send-to-PURCHASER");
    expect(sendToCard?.className).toMatch(/\bfocus(?:-visible|-within)?:/);

    sendToPurchaser.focus();
    await user.keyboard("[Space]");
    expect(sendToPurchaser).toBeChecked();

    const sendToRecipient = screen.getByRole("radio", {
      name: "Untuk orang lain",
    });
    sendToRecipient.focus();
    await user.keyboard("[Space]");
    expect(sendToRecipient).toBeChecked();

    const includeWhatsApp = screen.getByRole("checkbox", {
      name: "Siapkan juga pesan WhatsApp",
    });
    includeWhatsApp.focus();
    await user.keyboard("[Space]");
    expect(includeWhatsApp).toBeChecked();
    expect(await screen.findByLabelText("WhatsApp penerima")).toHaveAttribute(
      "id",
      "checkout-recipient-phone"
    );

    const vaPayment = screen.getByRole("radio", { name: /^Virtual Account/ });
    expect(vaPayment).toHaveAttribute("id", "checkout-payment-va");
    expect(vaPayment.closest("label")).toHaveAttribute("for", "checkout-payment-va");
    await user.click(vaPayment);
    expect(screen.getByLabelText("Bank Virtual Account")).toHaveAttribute(
      "id",
      "checkout-va-bank"
    );

    await user.click(screen.getAllByRole("button", { name: "Lanjut ke Pembayaran" })[0]);

    await waitFor(() => expect(recipientName).toHaveAttribute("aria-invalid", "true"));
    expect(recipientName).toHaveAttribute(
      "aria-describedby",
      "checkout-recipient-name-help checkout-recipient-name-error"
    );
    expect(document.getElementById("checkout-recipient-name-error")).toHaveTextContent(
      "Nama penerima wajib diisi"
    );
    expect(recipientName).toHaveFocus();
  });

  test("submits purchaser email checkout without recipient contact and goes straight to the status page for QRIS", async () => {
    const popup = {
      close: vi.fn(),
      location: { href: "" },
      document: {
        open: vi.fn(),
        write: vi.fn(),
        close: vi.fn(),
      },
    };

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          paymentLink: "https://app.scalev.id/order/public/secret-token",
          paymentOrderId: "KSP-123",
          statusSessionId: "status-session-1",
        }),
      });

    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("open", vi.fn(() => popup as never));

    renderCheckout();

    expect(screen.getByText("QRIS")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /^QRIS/ })).toBeChecked();

    fireEvent.change(screen.getByPlaceholderText("Nama kamu"), {
      target: { value: "Faiz" },
    });
    fireEvent.change(screen.getByPlaceholderText("nama@email.com"), {
      target: { value: "faiz@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("+62 812 3456 7890"), {
      target: { value: "0812-3456 7890" },
    });

    fireEvent.click(screen.getAllByRole("button", { name: "Lanjut ke Pembayaran" })[0]);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    const createPaymentCall = fetchMock.mock.calls[0];
    expect(createPaymentCall?.[0]).toBe("/api/scalev/create-payment");
    expect(JSON.parse(createPaymentCall?.[1]?.body as string)).toEqual(
      expect.objectContaining({
        sendTo: "PURCHASER",
        deliveryMethod: "EMAIL",
        customerPhone: "0812 3456 7890",
        recipientName: "Faiz",
      })
    );
    expect(JSON.parse(createPaymentCall?.[1]?.body as string)).not.toHaveProperty(
      "recipientPhone"
    );

    await waitFor(() => {
      expect(push).toHaveBeenCalledWith(
        "/checkout/success?order_id=KSP-123&status_session_id=status-session-1"
      );
    });

    // QRIS lands on our own QR page in one navigation: no popup at all.
    expect(window.open).not.toHaveBeenCalled();
    expect(popup.close).not.toHaveBeenCalled();
    // Still navigating: the submit buttons stay disabled (no second order).
    screen
      .getAllByRole("button", { name: /Memproses/ })
      .forEach((button) => expect(button).toBeDisabled());
  });

  test("re-enables submit after a failed payment request", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({ success: false, error: "Gagal membuat pembayaran." }),
      })
    );
    vi.stubGlobal("open", vi.fn(() => null));
    renderCheckout();

    fireEvent.change(screen.getByPlaceholderText("Nama kamu"), {
      target: { value: "Faiz" },
    });
    fireEvent.change(screen.getByPlaceholderText("nama@email.com"), {
      target: { value: "faiz@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("+62 812 3456 7890"), {
      target: { value: "0812-3456 7890" },
    });
    fireEvent.click(screen.getAllByRole("button", { name: "Lanjut ke Pembayaran" })[0]);

    expect(await screen.findByText("Gagal membuat pembayaran.")).toBeInTheDocument();
    screen
      .getAllByRole("button", { name: "Lanjut ke Pembayaran" })
      .forEach((button) => expect(button).toBeEnabled());
    expect(push).not.toHaveBeenCalled();
  });

  test("announces recipient fields only when the buyer changes them", async () => {
    renderCheckout();
    const announcer = screen.getByRole("status");
    expect(announcer).toHaveTextContent("");

    fireEvent.click(screen.getByRole("radio", { name: "Untuk orang lain" }));
    await waitFor(() =>
      expect(announcer).toHaveTextContent("Field email penerima wajib diisi.")
    );

    fireEvent.click(
      screen.getByRole("checkbox", { name: "Siapkan juga pesan WhatsApp" })
    );
    await waitFor(() =>
      expect(announcer).toHaveTextContent(
        "Field email dan WhatsApp penerima wajib diisi."
      )
    );
  });

  test("keeps the submit button disabled until a VA bank is available", () => {
    renderCheckout({
      availability: "available",
      storeUniqueId: "store-123",
      paymentOptions: [{ code: "va", label: "Virtual Account", subMethods: [] }],
    });

    screen
      .getAllByRole("button", { name: "Lanjut ke Pembayaran" })
      .forEach((button) => expect(button).toBeDisabled());
  });

  test("applies discount on Enter without submitting the checkout form", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          pricing: {
            code: "HEMAT10",
            discountAmount: 45000,
            totalAmount: 405000,
          },
        }),
      });

    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("open", vi.fn(() => null));

    renderCheckout();

    expect(screen.getByText("QRIS")).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText("Nama kamu"), {
      target: { value: "Faiz" },
    });
    fireEvent.change(screen.getByPlaceholderText("nama@email.com"), {
      target: { value: "faiz@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("+62 812 3456 7890"), {
      target: { value: "0812-3456 7000" },
    });

    const discountInput = screen.getByPlaceholderText("Masukkan kode promo");
    fireEvent.change(discountInput, {
      target: { value: "hemat10" },
    });
    fireEvent.keyDown(discountInput, { key: "Enter", code: "Enter" });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/discount-codes/preview");
    expect(push).not.toHaveBeenCalled();
  });

  test("suggests the fix for a typo email on blur", async () => {
    const user = userEvent.setup();
    renderCheckout();
    const email = screen.getByLabelText("Email", { selector: "#checkout-customer-email" });

    await user.type(email, "tri@gmail.con");
    await user.tab();
    expect(
      await screen.findByText("Cek lagi emailnya. Maksudnya tri@gmail.com?")
    ).toBeInTheDocument();

    await user.clear(email);
    await user.type(email, "tri@kantor.co.id");
    await user.tab();
    await waitFor(() =>
      expect(screen.queryByText(/Cek lagi emailnya/)).not.toBeInTheDocument()
    );

    await user.clear(email);
    await user.type(email, "tri@gmail");
    await user.tab();
    expect(
      await screen.findByText("Cek lagi emailnya. Maksudnya tri@gmail.com?")
    ).toBeInTheDocument();

    await user.clear(email);
    await user.type(email, "tri@gmail.com");
    await user.tab();
    await waitFor(() =>
      expect(screen.queryByText(/Cek lagi emailnya/)).not.toBeInTheDocument()
    );
  });

  test("checks the recipient email the same way", async () => {
    const user = userEvent.setup();
    renderCheckout();
    fireEvent.click(screen.getByRole("radio", { name: "Untuk orang lain" }));
    const email = screen.getByLabelText("Email penerima");

    await user.type(email, "dias@gmai.com");
    await user.tab();
    expect(
      await screen.findByText("Cek lagi emailnya. Maksudnya dias@gmail.com?")
    ).toBeInTheDocument();
  });
});
