"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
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
import {
  getQrisPngDataUrl,
  qrisDownloadFilename,
  triggerPngDownload,
} from "@/lib/checkout/download-qris";
import {
  clearInitialStatus,
  readInitialStatus,
} from "@/lib/checkout/initial-status";
import { formatCurrency } from "@/lib/constants";
import { formatJakartaPaymentDeadline, formatVoucherExpiryDate } from "@/lib/format-date";
import {
  paymentMethodLabel,
  vaBankLabel,
} from "@/lib/scalev/payment-method-label";
import type {
  PublicOrderPaymentInstructions,
  PublicOrderQrisInstructions,
  PublicOrderVaInstructions,
  PublicOrderStatusPayload,
} from "@/lib/scalev/types";
import { isScalevVABankCode } from "@/lib/scalev/types";
import { isScalevHostedPublicOrderUrl } from "@/lib/scalev/urls";
import {
  getSuccessDeliveryCopy,
  usesEmailDelivery,
  usesWhatsAppDelivery,
} from "@/lib/checkout/client";
import { useCartStore } from "@/store/cart-store";

type PublicVoucher = NonNullable<PublicOrderStatusPayload["vouchers"]>[number];
const INVALID_LINK_MESSAGE = "Link status pembayaran tidak valid atau sudah kedaluwarsa.";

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

// deliverVoucher records the email result and the wa.me link a moment after
// the voucher exists, so the first "completed" poll may not have them yet.
function whatsappLinkPending(voucher: PublicVoucher) {
  return usesWhatsAppDelivery(voucher.deliveryMethod) && !voucher.whatsappLink;
}

function emailPending(voucher: PublicVoucher) {
  return (
    usesEmailDelivery(voucher.deliveryMethod) &&
    voucher.emailStatus !== "SENT" &&
    voucher.emailStatus !== "FAILED"
  );
}

function waitingForDelivery(payload: PublicOrderStatusPayload) {
  if (payload.status !== "completed") return false;
  const vouchers = payload.vouchers?.length
    ? payload.vouchers
    : payload.voucher
      ? [payload.voucher]
      : [];
  return vouchers.some((voucher) => whatsappLinkPending(voucher) || emailPending(voucher));
}

const DELIVERY_EXTRA_POLLS = 4;

function SuccessContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { showToast } = useToast();
  const orderId = searchParams.get("order_id");
  const statusSessionId = searchParams.get("status_session_id");
  const completePendingCheckout = useCartStore((state) => state.completePendingCheckout);
  const clearPendingCheckout = useCartStore((state) => state.clearPendingCheckout);
  const hasValidAccessLink = Boolean(orderId && statusSessionId);

  // create-payment hands over a first payload (QR included) so the buyer sees
  // the payment screen at once; the first poll below then confirms it.
  const [initialPayload] = useState(() =>
    hasValidAccessLink ? readInitialStatus(statusSessionId, orderId) : null
  );
  const [payload, setPayload] = useState<PublicOrderStatusPayload | null>(
    initialPayload
  );
  const [isLoading, setIsLoading] = useState(
    hasValidAccessLink && !initialPayload
  );
  const [error, setError] = useState<string | null>(
    hasValidAccessLink ? null : INVALID_LINK_MESSAGE
  );
  const [refreshKey, setRefreshKey] = useState(0);

  const paymentLink = payload?.paymentLink;
  const paymentInstructions = payload?.paymentInstructions;
  const paymentExpired = useHasReached(paymentInstructions?.expiresAt);
  const vouchers = useMemo(() => {
    if (payload?.vouchers?.length) {
      return payload.vouchers;
    }

    return payload?.voucher ? [payload.voucher] : [];
  }, [payload]);
  const isMultiVoucher = vouchers.length > 1;

  const fetchStatus = useCallback(async () => {
    if (!orderId || !statusSessionId) {
      throw new Error(INVALID_LINK_MESSAGE);
    }

    const response = await fetch("/api/orders/public-status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      body: JSON.stringify({ orderId, statusSessionId }),
    });

    if (!response.ok) {
      throw new Error("Gagal memuat status pesanan.");
    }

    return (await response.json()) as PublicOrderStatusPayload;
  }, [orderId, statusSessionId]);

  useEffect(() => {
    if (!hasValidAccessLink) {
      return;
    }

    let cancelled = false;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    let linkAttempts = 0;
    const maxAttempts = 12;

    const poll = async () => {
      try {
        const result = await fetchStatus();
        if (!result || cancelled) return;

        setPayload(result);
        setError(null);
        setIsLoading(false);
        clearInitialStatus(statusSessionId);

        if (result.status === "completed" || result.status === "failed") {
          if (
            waitingForDelivery(result) &&
            linkAttempts < DELIVERY_EXTRA_POLLS
          ) {
            linkAttempts += 1;
            timeoutId = setTimeout(poll, 2500);
          }
          return;
        }

        attempts += 1;
        if (attempts >= maxAttempts) {
          setError("Kami belum menerima konfirmasi terbaru. Cek lagi beberapa saat lagi.");
          setIsLoading(false);
          return;
        }

        timeoutId = setTimeout(poll, 2500);
      } catch (pollError) {
        console.error("Public status polling failed:", pollError);
        if (!cancelled) {
          setError("Kami belum menerima konfirmasi terbaru. Cek lagi beberapa saat lagi.");
          setIsLoading(false);
        }
      }
    };

    void poll();

    return () => {
      cancelled = true;
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [fetchStatus, hasValidAccessLink, refreshKey, statusSessionId]);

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

  const handleCheckStatusAgain = () => {
    if (!hasValidAccessLink) {
      return;
    }
    setError(null);
    setIsLoading(true);
    setRefreshKey((value) => value + 1);
  };

  const handleDownloadPDF = async (voucher: PublicVoucher) => {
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

  const handleCopyVaNumber = async (vaNumber: string) => {
    try {
      await navigator.clipboard.writeText(vaNumber);
      showToast("Nomor virtual account disalin.", "success");
    } catch (copyError) {
      console.error("Failed to copy virtual account number:", copyError);
      showToast("Gagal menyalin nomor virtual account.", "error");
    }
  };

  const handleOpenPaymentPage = () => {
    if (!paymentLink) {
      showToast("Link pembayaran belum tersedia.", "error");
      return;
    }

    window.open(paymentLink, "_blank");
  };

  const handleDownloadQris = async () => {
    if (!payload?.orderId || !hasQrisDownloadSource(paymentInstructions)) {
      showToast("QR Code belum tersedia.", "error");
      return;
    }

    try {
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

  if (error && !payload) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background p-4 text-center">
        <AlertCircle className="mb-4 size-14 text-destructive" />
        <h1 className="text-2xl font-semibold text-foreground">Status belum tersedia</h1>
        <p className="mt-3 max-w-md text-muted-foreground">{error}</p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <Button onClick={handleCheckStatusAgain}>Cek Lagi</Button>
          <Button variant="outline" onClick={() => router.push("/")}>
            Kembali ke Beranda
          </Button>
        </div>
      </div>
    );
  }

  const isCompleted = payload?.status === "completed" && vouchers.length > 0;
  const isFailed = payload?.status === "failed";
  const isHostedPaymentLink =
    paymentLink && isScalevHostedPublicOrderUrl(paymentLink);

  if (!isCompleted && !isFailed && payload?.orderDetails) {
    return (
      <div className="min-h-screen bg-muted/30 px-4 py-10">
        <div className="mx-auto max-w-2xl">
          {/* Header */}
          <div className="mb-6 flex items-center justify-between px-2">
            <div className="flex items-center gap-2 font-semibold text-primary">
              <Store className="size-5" />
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
                    onClick={() => {
                      navigator.clipboard.writeText(payload.orderId);
                      showToast("Order ID disalin", "success");
                    }}
                    className="text-muted-foreground hover:text-foreground"
                    title="Salin Order ID"
                  >
                    <Copy className="size-3.5" />
                  </button>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {new Date(payload.orderDetails.createdAt).toLocaleString("id-ID", {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  }).replace(" pukul", ",")}
                </p>
              </div>
              <div className="sm:text-right">
                <p className="text-xs font-medium text-muted-foreground">Total</p>
                <div className="mt-1 flex items-center gap-1 sm:justify-end">
                  <button 
                    onClick={() => {
                      navigator.clipboard.writeText(payload.orderDetails!.totalAmount.toString());
                      showToast("Total disalin", "success");
                    }}
                    className="text-muted-foreground hover:text-foreground"
                    title="Salin Total"
                  >
                    <Copy className="size-3.5" />
                  </button>
                  <p className="font-semibold text-foreground">
                    {formatCurrency(payload.orderDetails.totalAmount)}
                  </p>
                </div>
                <button
                  type="button"
                  className="mt-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
                  onClick={() => window.location.reload()}
                >
                  Lihat Riwayat Status Pemesanan
                </button>
              </div>
            </div>

            {/* Customer Info */}
            <div className="border-b border-border bg-muted/30 p-6">
              <div className="grid gap-6 sm:grid-cols-2">
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Nama Pemesan</p>
                  <p className="mt-1 font-medium text-foreground">{payload.orderDetails.customerName}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">No. Telepon Pemesan</p>
                  <p className="mt-1 font-medium text-foreground">
                    {payload.orderDetails.customerPhone.replace(/(\d{3})\d+(\d{3})/, '$1***$2')}
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-xs font-medium text-muted-foreground">Email</p>
                  <p className="mt-1 font-medium text-foreground">{payload.orderDetails.customerEmail}</p>
                </div>
              </div>
            </div>

            {/* Order Items */}
            <div className="border-b border-border p-6">
              <div className="space-y-4">
                {payload.orderDetails.items.map((item, idx) => (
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
                <p>{formatCurrency(payload.orderDetails.totalAmount)}</p>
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
                  onCopy={handleCopyVaNumber}
                />
              ) : null}
              {paymentLink ? (
                <div className={paymentInstructions ? "mt-3 text-center" : "mt-6 text-center"}>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 w-full"
                    onClick={handleOpenPaymentPage}
                  >
                    Buka Halaman Pembayaran
                  </Button>
                </div>
              ) : null}
            </div>
          </div>
          
          <Button
            type="button"
            className="mt-6 min-h-11 w-full"
            onClick={handleCheckStatusAgain}
          >
            <RefreshCcw className="mr-2 size-4" aria-hidden="true" />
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
            ) : isFailed ? (
              <AlertCircle className="mx-auto mb-4 size-16 text-destructive" />
            ) : (
              <Loader2 className="mx-auto mb-4 size-16 animate-spin text-primary" />
            )}

            <h1 className="font-sans text-3xl font-semibold text-foreground">
              {isCompleted
                ? "Voucher Berhasil Dibuat"
                : isFailed
                  ? "Pembayaran Tidak Berhasil"
                  : "Menunggu Pembayaran"}
            </h1>
            <p className="mx-auto mt-3 max-w-2xl text-muted-foreground">
              {isCompleted
                ? isMultiVoucher
                  ? "Semua voucher di pesanan ini sudah siap digunakan."
                  : "Voucher kamu sudah siap digunakan."
                : payload?.message || "Selesaikan pembayaran untuk menerima voucher."}
            </p>
          </div>

          {error && !isCompleted && !isFailed ? (
            <div className="mt-6 rounded-2xl border border-border bg-muted px-4 py-3 text-sm text-foreground">
              {error}
            </div>
          ) : null}

          {isHostedPaymentLink && !isCompleted && !isFailed ? (
            <div className="mt-6 rounded-2xl border border-border bg-background px-4 py-3 text-sm text-muted-foreground">
              Jika pembayaran belum selesai, buka kembali halaman pembayaran dari tombol di bawah.
            </div>
          ) : null}

          {paymentInstructions?.kind === "qris" && !isCompleted && !isFailed ? (
            <div className="mt-8 rounded-2xl border border-border bg-background p-5 text-center">
              {!paymentExpired ? (
                <>
                  <p className="text-sm font-medium text-foreground">Scan QRIS untuk membayar</p>
                  <div className="mx-auto mt-4 w-fit rounded-2xl bg-white p-4">
                    <QrisPaymentCode instructions={paymentInstructions} />
                  </div>
                  {paymentInstructions.amount ? (
                    <p className="mt-4 font-semibold text-foreground">
                      {formatCurrency(paymentInstructions.amount)}
                    </p>
                  ) : null}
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
                  className="mt-6 min-h-11 w-full sm:w-auto"
                  onClick={handleDownloadQris}
                >
                  <Download className="size-4" aria-hidden="true" />
                  Download QR Code
                </Button>
              ) : null}
            </div>
          ) : null}

          {paymentInstructions?.kind === "va" && !isCompleted && !isFailed ? (
            <div className="mt-8 rounded-2xl border border-border bg-background p-5">
              <VaPaymentDetails
                instructions={paymentInstructions}
                expired={paymentExpired}
                onCopy={handleCopyVaNumber}
              />
            </div>
          ) : null}

          {!isCompleted && !isFailed ? (
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center">
              {paymentLink ? (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={handleOpenPaymentPage}
                >
                  Buka Halaman Pembayaran
                </Button>
              ) : null}
              <Button type="button" className="min-h-11" onClick={handleCheckStatusAgain}>
                Cek Status Lagi
              </Button>
            </div>
          ) : null}

          {isCompleted ? (
            <>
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
                          customerEmail={payload?.orderDetails?.customerEmail}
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
                          onCheckAgain={handleCheckStatusAgain}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11 w-full sm:w-auto"
                          onClick={() => handleDownloadPDF(voucher)}
                        >
                          <Download className="mr-2 size-4" />
                          Download PDF
                        </Button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>

            </>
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
  voucher: PublicVoucher;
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
}: {
  voucher: PublicVoucher;
  onCheckAgain: () => void;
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
