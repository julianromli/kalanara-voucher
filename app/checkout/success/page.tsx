"use client";

import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  CheckCircle,
  Download,
  Loader2,
  Store,
  RefreshCcw,
  Copy,
  MessageCircle,
} from "lucide-react";
import QRCode from "react-qr-code";
import { Button } from "@/components/ui/button";
import { useToast } from "@/context/ToastContext";
import { useHasReached } from "@/hooks/use-has-reached";
import { formatCurrency } from "@/lib/constants";
import {
  formatJakartaOrderDateTime,
  formatJakartaPaymentDeadline,
  formatVoucherExpiryDate,
} from "@/lib/format-date";
import {
  paymentMethodLabel,
  vaBankLabel,
} from "@/lib/scalev/payment-method-label";
import type {
  PublicOrderPaymentInstructions,
  PublicOrderQrisInstructions,
  PublicOrderVaInstructions,
  PublicOrderVoucherPayload,
} from "@/lib/scalev/types";
import { isScalevVABankCode } from "@/lib/scalev/types";
import {
  getSuccessDeliveryCopy,
  usesWhatsAppDelivery,
} from "@/lib/checkout/client";
import { useCartStore } from "@/store/cart-store";
import {
  emailPending,
  useOrderStatus,
  whatsappLinkPending,
} from "@/app/checkout/success/use-order-status";

function QrisPaymentCode({
  instructions,
}: {
  instructions: PublicOrderPaymentInstructions;
}) {
  if (instructions.kind !== "qris") {
    return null;
  }

  if (instructions.qrString) {
    return <QRCode value={instructions.qrString} size={220} />;
  }

  if (instructions.qrImageUrl) {
    return (
      // Provider QR images may be data: URLs or short-lived payment hosts.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={instructions.qrImageUrl}
        alt="Kode QRIS"
        width={220}
        height={220}
      />
    );
  }

  return null;
}

function hasQrisDownloadSource(
  instructions?: PublicOrderPaymentInstructions | null
): instructions is PublicOrderQrisInstructions {
  return (
    instructions?.kind === "qris" &&
    Boolean(instructions.qrString || instructions.qrImageUrl)
  );
}

function VaPaymentDetails({
  instructions,
  expired,
  onCopy,
}: {
  instructions: PublicOrderVaInstructions;
  expired: boolean;
  onCopy: (vaNumber: string) => void;
}) {
  const bankCode = instructions.bankCode?.trim().toUpperCase();
  const bankName = bankCode
    ? isScalevVABankCode(bankCode)
      ? vaBankLabel(bankCode)
      : bankCode
    : null;

  return (
    <div className="text-center">
      {!expired ? (
        <>
          <p className="text-xs font-medium text-muted-foreground">
            Nomor Virtual Account
          </p>
          {bankName ? (
            <p className="mt-1 text-sm text-muted-foreground">Bank {bankName}</p>
          ) : null}
          <div className="mx-auto mt-3 flex w-fit items-center gap-2 rounded-xl border border-border bg-card px-4 py-3">
            <span className="font-mono text-lg font-semibold tracking-wide text-foreground">
              {instructions.vaNumber}
            </span>
            <button
              type="button"
              aria-label="Salin nomor virtual account"
              className="inline-flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground"
              onClick={() => onCopy(instructions.vaNumber)}
            >
              <Copy className="size-4" aria-hidden="true" />
            </button>
          </div>
          {instructions.vaName ? (
            <p className="mt-3 text-sm text-muted-foreground">
              {instructions.vaName}
            </p>
          ) : null}
          {instructions.amount ? (
            <p className="mt-2 font-semibold text-foreground">
              {formatCurrency(instructions.amount)}
            </p>
          ) : null}
        </>
      ) : null}
      <QrisPaymentDeadline expiresAt={instructions.expiresAt} expired={expired} />
    </div>
  );
}

function QrisPaymentDeadline({
  expiresAt,
  expired,
}: {
  expiresAt?: string | null;
  expired: boolean;
}) {
  if (!expiresAt) {
    return null;
  }

  const stamp = formatJakartaPaymentDeadline(expiresAt);
  if (!expired && !stamp) {
    return null;
  }

  return (
    <p
      className={
        expired
          ? "mt-3 text-sm font-medium text-destructive"
          : "mt-3 text-sm text-muted-foreground"
      }
    >
      {expired ? "QR sudah kedaluwarsa" : `Bayar sebelum ${stamp}`}
    </p>
  );
}

function SuccessContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { showToast } = useToast();
  const orderId = searchParams.get("order_id");
  const statusSessionId = searchParams.get("status_session_id");
  const completePendingCheckout = useCartStore((state) => state.completePendingCheckout);
  const clearPendingCheckout = useCartStore((state) => state.clearPendingCheckout);
  const { payload, error, isLoading, isRefreshing, pollStopped, refresh } =
    useOrderStatus(orderId, statusSessionId);

  const paymentLink = payload?.paymentLink;
  const paymentInstructions = payload?.paymentInstructions;
  const paymentExpired = useHasReached(paymentInstructions?.expiresAt);
  const vouchers = payload?.vouchers ?? [];
  const isMultiVoucher = vouchers.length > 1;

  useEffect(() => {
    if (!orderId || !payload) {
      return;
    }

    if (payload.status === "completed") {
      completePendingCheckout(orderId);
      return;
    }

    if (payload.status === "failed") {
      clearPendingCheckout(orderId);
    }
  }, [clearPendingCheckout, completePendingCheckout, orderId, payload]);

  const copyToClipboard = async (
    text: string,
    successMessage: string,
    failureMessage: string
  ) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMessage, "success");
    } catch (copyError) {
      console.error("Failed to copy to clipboard:", copyError);
      showToast(failureMessage, "error");
    }
  };

  const handleDownloadPDF = async (voucher: PublicOrderVoucherPayload) => {
    try {
      // jsPDF is heavy and only needed on download, so it loads on demand.
      const { downloadPDF, generateVoucherPDF } = await import("@/lib/pdf");
      const blob = await generateVoucherPDF({
        code: voucher.voucherCode,
        serviceName: voucher.serviceName,
        recipientName: voucher.recipientName,
        senderName: voucher.senderName,
        senderMessage: voucher.senderMessage || undefined,
        expiryDate: voucher.expiryDate,
      });
      downloadPDF(blob, `kalanara-voucher-${voucher.voucherCode}.pdf`);
    } catch (downloadError) {
      console.error("Failed to generate PDF:", downloadError);
      showToast("Gagal membuat PDF. Silakan coba lagi.", "error");
    }
  };

  const handleDownloadQris = async () => {
    if (!payload?.orderId || !hasQrisDownloadSource(paymentInstructions)) {
      showToast("QR Code belum tersedia.", "error");
      return;
    }

    try {
      // The qrcode encoder is only needed for this download.
      const { getQrisPngDataUrl, qrisDownloadFilename, triggerPngDownload } =
        await import("@/lib/checkout/download-qris");
      const dataUrl = await getQrisPngDataUrl(paymentInstructions);
      if (!dataUrl) {
        showToast("QR Code belum tersedia.", "error");
        return;
      }
      triggerPngDownload(dataUrl, qrisDownloadFilename(payload.orderId));
    } catch (downloadError) {
      console.error("Failed to download QRIS:", downloadError);
      showToast("Gagal mengunduh QR Code. Silakan coba lagi.", "error");
    }
  };

  if (isLoading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background p-4">
        <Loader2 className="mb-4 size-12 animate-spin text-primary" />
        <h1 className="text-xl font-semibold text-foreground">Memuat status pembayaran...</h1>
        <p className="mt-2 max-w-md text-center text-sm text-muted-foreground">
          Kami sedang mengecek status pesanan dan menyiapkan voucher kamu.
        </p>
      </div>
    );
  }

  if (!payload) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background p-4 text-center">
        <AlertCircle className="mb-4 size-14 text-destructive" />
        <h1 className="text-2xl font-semibold text-foreground">Status belum tersedia</h1>
        <p className="mt-3 max-w-md text-muted-foreground">{error}</p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <Button onClick={refresh}>Cek Lagi</Button>
          <Button variant="outline" onClick={() => router.push("/")}>
            Kembali ke Beranda
          </Button>
        </div>
      </div>
    );
  }

  const isCompleted = payload.status === "completed" && vouchers.length > 0;
  const isFailed = payload.status === "failed";

  if (!isCompleted && !isFailed) {
    const { orderDetails } = payload;

    return (
      <div className="min-h-screen bg-muted/30 px-4 py-10">
        <div className="mx-auto max-w-2xl">
          {/* Header */}
          <div className="mb-6 flex items-center justify-between px-2">
            <div className="flex items-center gap-2 font-semibold text-primary">
              <Store className="size-5" aria-hidden="true" />
              Kalanara Spa
            </div>
            <div className="rounded bg-warning/10 px-3 py-1 text-xs font-semibold text-warning">
              Menunggu Pembayaran
            </div>
          </div>

          <div className="rounded-xl border border-border bg-white shadow-sm">
            {/* Order Info */}
            <div className="flex flex-col gap-4 border-b border-border p-6 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="text-xs font-medium text-muted-foreground">Order ID</p>
                <div className="mt-1 flex items-center gap-2">
                  <p className="font-semibold text-foreground">{payload.orderId}</p>
                  <button
                    type="button"
                    onClick={() =>
                      void copyToClipboard(
                        payload.orderId,
                        "Order ID disalin.",
                        "Gagal menyalin Order ID."
                      )
                    }
                    className="text-muted-foreground transition-colors hover:text-foreground"
                    aria-label="Salin Order ID"
                  >
                    <Copy className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {formatJakartaOrderDateTime(orderDetails.createdAt)}
                </p>
              </div>
              <div className="sm:text-right">
                <p className="text-xs font-medium text-muted-foreground">Total</p>
                <div className="mt-1 flex items-center gap-1 sm:justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      void copyToClipboard(
                        orderDetails.totalAmount.toString(),
                        "Total disalin.",
                        "Gagal menyalin total."
                      )
                    }
                    className="text-muted-foreground transition-colors hover:text-foreground"
                    aria-label="Salin total pembayaran"
                  >
                    <Copy className="size-3.5" aria-hidden="true" />
                  </button>
                  <p className="font-semibold text-foreground">
                    {formatCurrency(orderDetails.totalAmount)}
                  </p>
                </div>
                <button
                  type="button"
                  className="mt-1 text-xs font-medium text-primary underline-offset-4 hover:underline disabled:opacity-60"
                  onClick={refresh}
                  disabled={isRefreshing}
                  aria-busy={isRefreshing}
                >
                  Perbarui Status
                </button>
              </div>
            </div>

            {/* Customer Info */}
            <div className="border-b border-border bg-muted/30 p-6">
              <div className="grid gap-6 sm:grid-cols-2">
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Nama Pemesan</p>
                  <p className="mt-1 font-medium text-foreground">{orderDetails.customerName}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">No. Telepon Pemesan</p>
                  <p className="mt-1 font-medium text-foreground">
                    {orderDetails.customerPhone.replace(/(\d{3})\d+(\d{3})/, '$1***$2')}
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-xs font-medium text-muted-foreground">Email</p>
                  <p className="mt-1 font-medium text-foreground">{orderDetails.customerEmail}</p>
                </div>
              </div>
            </div>

            {/* Order Items */}
            <div className="border-b border-border p-6">
              <div className="space-y-4">
                {orderDetails.items.map((item, idx) => (
                  <div key={idx} className="flex items-start justify-between border-b border-border/50 pb-4 last:border-0 last:pb-0">
                    <div>
                      <p className="font-semibold text-foreground">{item.serviceName}</p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        Kuantitas: {item.quantity} x {formatCurrency(item.price)}
                      </p>
                    </div>
                    <p className="font-semibold text-foreground">{formatCurrency(item.price * item.quantity)}</p>
                  </div>
                ))}
              </div>
              <div className="mt-6 flex items-center justify-between border-t border-border pt-4 font-semibold text-foreground">
                <p>Total</p>
                <p>{formatCurrency(orderDetails.totalAmount)}</p>
              </div>
            </div>

            {/* Payment Section */}
            <div className="rounded-b-xl bg-muted/30 p-6">
              <div className="mb-6 flex justify-between">
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Status Pembayaran</p>
                  <p className="mt-1 font-semibold text-warning">Belum Dibayar</p>
                </div>
                <div className="text-right">
                  <p className="text-xs font-medium text-muted-foreground">Metode Pembayaran</p>
                  <p className="mt-1 font-semibold text-foreground">
                    {paymentMethodLabel(payload.paymentMethod)}
                  </p>
                </div>
              </div>

              {paymentInstructions?.kind === "qris" ? (
                <div className="text-center">
                  {!paymentExpired ? (
                    <>
                      <div className="mx-auto w-fit rounded-xl border border-border bg-card p-3">
                        <QrisPaymentCode instructions={paymentInstructions} />
                      </div>
                      <p className="mt-3 text-xs font-medium text-muted-foreground">
                        Powered by <span className="font-bold text-foreground">QRIS</span>
                      </p>
                    </>
                  ) : null}
                  <QrisPaymentDeadline
                    expiresAt={paymentInstructions.expiresAt}
                    expired={paymentExpired}
                  />
                  {!paymentExpired && hasQrisDownloadSource(paymentInstructions) ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="mt-6 min-h-11 w-full"
                      onClick={handleDownloadQris}
                    >
                      <Download className="size-4" aria-hidden="true" />
                      Download QR Code
                    </Button>
                  ) : null}
                </div>
              ) : null}
              {paymentInstructions?.kind === "va" ? (
                <VaPaymentDetails
                  instructions={paymentInstructions}
                  expired={paymentExpired}
                  onCopy={(vaNumber) =>
                    void copyToClipboard(
                      vaNumber,
                      "Nomor virtual account disalin.",
                      "Gagal menyalin nomor virtual account."
                    )
                  }
                />
              ) : null}
              {paymentLink ? (
                <div className={paymentInstructions ? "mt-3 text-center" : "mt-6 text-center"}>
                  <Button asChild variant="outline" className="min-h-11 w-full">
                    <a href={paymentLink} target="_blank" rel="noopener noreferrer">
                      Buka Halaman Pembayaran
                    </a>
                  </Button>
                </div>
              ) : null}
            </div>
          </div>

          {pollStopped ? (
            <div
              role="status"
              className="mt-6 flex flex-col gap-3 rounded-xl border border-border bg-card p-4 text-sm text-foreground sm:flex-row sm:items-center sm:justify-between"
            >
              <p>
                Kami belum menerima konfirmasi pembayaran. Kalau kamu sudah membayar,
                cek lagi untuk memperbarui status.
              </p>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 shrink-0"
                onClick={refresh}
                disabled={isRefreshing}
              >
                Cek lagi
              </Button>
            </div>
          ) : null}

          <Button
            type="button"
            className="mt-6 min-h-11 w-full"
            onClick={refresh}
            disabled={isRefreshing}
            aria-busy={isRefreshing}
          >
            {isRefreshing ? (
              <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCcw className="mr-2 size-4" aria-hidden="true" />
            )}
            Cek Status Pembayaran
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background px-4 py-10">
      <div className="mx-auto max-w-4xl">
        <div className="rounded-3xl border border-border bg-card p-6 shadow-spa sm:p-8">
          <div className="text-center">
            {isCompleted ? (
              <CheckCircle className="mx-auto mb-4 size-16 text-success" />
            ) : (
              <AlertCircle className="mx-auto mb-4 size-16 text-destructive" />
            )}

            <h1 className="font-sans text-3xl font-semibold text-foreground">
              {isCompleted ? "Voucher Berhasil Dibuat" : "Pembayaran Tidak Berhasil"}
            </h1>
            <p className="mx-auto mt-3 max-w-2xl text-muted-foreground">
              {isCompleted
                ? isMultiVoucher
                  ? "Semua voucher di pesanan ini sudah siap digunakan."
                  : "Voucher kamu sudah siap digunakan."
                : payload.message || "Pembayaran tidak berhasil diproses."}
            </p>
          </div>

          {isCompleted ? (
            <div className="mt-8 space-y-4">
              {vouchers.map((voucher, index) => (
                <article
                  key={voucher.voucherCode}
                  className="rounded-2xl border border-border bg-background p-5"
                >
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="text-xs font-medium uppercase leading-relaxed tracking-[0.06em] text-muted-foreground">
                        Voucher {index + 1}
                      </p>
                      <h2 className="mt-2 text-xl font-semibold text-foreground">
                        {voucher.serviceName}
                      </h2>
                      <p className="mt-1 text-sm text-muted-foreground">
                        Untuk {voucher.recipientName} • {voucher.serviceDuration} menit
                      </p>
                      <VoucherDeliveryCopy
                        voucher={voucher}
                        customerEmail={payload.orderDetails.customerEmail}
                      />
                    </div>
                    <div className="shrink-0 rounded-xl bg-primary px-4 py-3 text-center text-primary-foreground">
                      <p className="text-xs uppercase tracking-[0.16em] opacity-80">
                        Kode
                      </p>
                      <p className="font-mono text-lg font-bold tracking-wider">
                        {voucher.voucherCode}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 grid gap-3 border-t border-border pt-4 text-sm sm:grid-cols-3">
                    <div>
                      <p className="text-muted-foreground">Nilai</p>
                      <p className="font-medium text-foreground">
                        {formatCurrency(voucher.amount)}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Berlaku sampai</p>
                      <p className="font-medium text-foreground">
                        {formatVoucherExpiryDate(voucher.expiryDate)}
                      </p>
                    </div>
                    <div className="flex flex-col gap-2 sm:items-end">
                      <VoucherDeliveryActions
                        voucher={voucher}
                        onCheckAgain={refresh}
                        isRefreshing={isRefreshing}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-11 w-full sm:w-auto"
                        onClick={() => handleDownloadPDF(voucher)}
                      >
                        <Download className="mr-2 size-4" aria-hidden="true" />
                        Download PDF
                      </Button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function VoucherDeliveryCopy({
  voucher,
  customerEmail,
}: {
  voucher: PublicOrderVoucherPayload;
  customerEmail?: string | null;
}) {
  const copy = getSuccessDeliveryCopy(voucher, customerEmail);

  return (
    <div className="mt-2 space-y-1 text-sm text-muted-foreground">
      {copy.email ? <p>{copy.email}</p> : null}
      {copy.whatsapp ? <p>{copy.whatsapp}</p> : null}
    </div>
  );
}

// The WhatsApp button once the link is saved, and "Cek lagi" while the link
// or the email result is still missing, so a page that stopped polling can
// still catch up.
function VoucherDeliveryActions({
  voucher,
  onCheckAgain,
  isRefreshing,
}: {
  voucher: PublicOrderVoucherPayload;
  onCheckAgain: () => void;
  isRefreshing: boolean;
}) {
  const showCheckAgain = whatsappLinkPending(voucher) || emailPending(voucher);

  return (
    <>
      {usesWhatsAppDelivery(voucher.deliveryMethod) && voucher.whatsappLink ? (
        <Button asChild className="min-h-11 w-full sm:w-auto">
          <a href={voucher.whatsappLink} target="_blank" rel="noopener noreferrer">
            <MessageCircle className="mr-2 size-4" aria-hidden="true" />
            Kirim lewat WhatsApp
          </a>
        </Button>
      ) : null}
      {showCheckAgain ? (
        <Button
          type="button"
          variant="outline"
          className="min-h-11 w-full sm:w-auto"
          onClick={onCheckAgain}
          disabled={isRefreshing}
          aria-busy={isRefreshing}
        >
          <RefreshCcw className="mr-2 size-4" aria-hidden="true" />
          Cek lagi
        </Button>
      ) : null}
    </>
  );
}

export default function CheckoutSuccessPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-background">
          <Loader2 className="size-10 animate-spin text-primary" />
        </div>
      }
    >
      <SuccessContent />
    </Suspense>
  );
}
