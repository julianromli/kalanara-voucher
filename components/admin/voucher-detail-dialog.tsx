"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import {
  Cancel01Icon,
  CancelCircleIcon,
  Clock01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getVoucherDetail } from "@/lib/actions/vouchers";
import { formatCurrency } from "@/lib/constants";
import { formatJakartaOrderDateTime, formatVoucherExpiryDate } from "@/lib/format-date";
import { cn } from "@/lib/utils";
import {
  isBundle,
  sessionProgress,
  voucherEventLabel,
  voucherSourceLabel,
  type VoucherAdminDetail,
  type VoucherAdminListRow,
  type VoucherAdminSession,
} from "@/lib/vouchers/admin";
import { VOUCHER_STATUS_LABELS, type VoucherStatus } from "@/lib/vouchers/status";

const STATUS_STYLE: Record<VoucherStatus, { color: string; icon: IconSvgElement }> = {
  ACTIVE: { color: "bg-primary/10 text-primary", icon: Clock01Icon },
  REDEEMED: { color: "bg-primary/10 text-primary", icon: Tick02Icon },
  EXPIRED: { color: "bg-destructive/10 text-destructive", icon: CancelCircleIcon },
  VOIDED: { color: "bg-muted text-muted-foreground", icon: Cancel01Icon },
};

export function VoucherStatusBadge({ status }: { status: VoucherStatus }) {
  const style = STATUS_STYLE[status];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-xs whitespace-nowrap",
        style.color,
      )}
    >
      <HugeiconsIcon icon={style.icon} size={12} />
      {VOUCHER_STATUS_LABELS[status]}
    </span>
  );
}

/** Opens the order that issued the voucher, also when that order is archived. */
export function voucherOrderPath(voucher: Pick<VoucherAdminListRow, "code" | "order_id">) {
  return voucher.order_id
    ? `/admin/purchases?order=${encodeURIComponent(voucher.order_id)}`
    : `/admin/purchases?query=${encodeURIComponent(voucher.code)}`;
}

/** Loads one voucher's sessions and history. Mount with `key={voucherId}`. */
function VoucherDetailLoader({
  voucherId,
  children,
}: {
  voucherId: string;
  children: (detail: VoucherAdminDetail) => ReactNode;
}) {
  const [detail, setDetail] = useState<VoucherAdminDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getVoucherDetail(voucherId)
      .then((result) => {
        if (!cancelled) setDetail(result);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [voucherId, attempt]);

  if (failed) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3" role="alert">
        <p className="text-sm text-destructive">Detail voucher gagal dimuat.</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setFailed(false);
            setAttempt((count) => count + 1);
          }}
        >
          Coba lagi
        </Button>
      </div>
    );
  }
  if (!detail) {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        Memuat detail voucher…
      </p>
    );
  }
  return <>{children(detail)}</>;
}

function sessionState(session: VoucherAdminSession) {
  if (!session.redeemedAt) return "Belum dipakai";
  const by = session.redeemedBy ? ` oleh ${session.redeemedBy}` : "";
  return `Dipakai ${formatJakartaOrderDateTime(session.redeemedAt)}${by}`;
}

interface VoucherSessionPickerProps {
  voucherId: string;
  value: string | null;
  onChange: (sessionId: string) => void;
  disabled?: boolean;
}

/** Lets staff choose which session of a bundle to redeem. */
export function VoucherSessionPicker({
  voucherId,
  value,
  onChange,
  disabled = false,
}: VoucherSessionPickerProps) {
  return (
    <VoucherDetailLoader key={voucherId} voucherId={voucherId}>
      {({ sessions }) => (
        <fieldset className="space-y-2" disabled={disabled}>
          <legend className="mb-2 text-sm text-muted-foreground">
            Pilih sesi yang ditukarkan
          </legend>
          {sessions.map((session) => {
            const used = Boolean(session.redeemedAt);
            return (
              <label
                key={session.id}
                className={cn(
                  "flex min-h-11 items-start gap-3 rounded-lg border border-border p-3 text-sm",
                  used ? "cursor-not-allowed opacity-60" : "cursor-pointer",
                  value === session.id && "border-primary bg-primary/5",
                )}
              >
                <input
                  type="radio"
                  name="voucher-session"
                  value={session.id}
                  checked={value === session.id}
                  disabled={used}
                  onChange={() => onChange(session.id)}
                  className="mt-0.5 size-4 shrink-0 accent-primary"
                />
                <span className="min-w-0">
                  <span className="block font-medium text-foreground">
                    {session.position}. {session.name}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {session.duration} menit · {used ? "Sudah dipakai" : "Belum dipakai"}
                  </span>
                </span>
              </label>
            );
          })}
        </fieldset>
      )}
    </VoucherDetailLoader>
  );
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium break-words">{children}</dd>
    </div>
  );
}

interface VoucherDetailDialogProps {
  voucher: VoucherAdminListRow | null;
  onClose: () => void;
  /** Opens the redeem confirmation, with a session when one was chosen. */
  onRedeem: (voucher: VoucherAdminListRow, sessionId?: string) => void;
}

export function VoucherDetailDialog({ voucher, onClose, onRedeem }: VoucherDetailDialogProps) {
  const canRedeem = voucher?.status === "ACTIVE" && !voucher.archived_at;

  return (
    <Dialog open={Boolean(voucher)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Detail voucher</DialogTitle>
          <DialogDescription className="font-mono">{voucher?.code}</DialogDescription>
        </DialogHeader>

        {voucher ? (
          <div className="min-w-0 space-y-4">
            <dl className="space-y-2 rounded-xl bg-muted/50 p-4">
              <DetailRow label="Status">
                <VoucherStatusBadge status={voucher.status} />
                {voucher.archived_at ? (
                  <span className="ml-2 text-xs text-muted-foreground">Diarsipkan</span>
                ) : null}
              </DetailRow>
              <DetailRow label="Layanan">{voucher.service_name}</DetailRow>
              <DetailRow label="Penerima">{voucher.recipient_name}</DetailRow>
              <DetailRow label="Email">{voucher.recipient_email || "-"}</DetailRow>
              <DetailRow label="Nilai">{formatCurrency(voucher.amount)}</DetailRow>
              {voucher.paid_amount !== null && voucher.paid_amount !== voucher.amount ? (
                <DetailRow label="Dibayar">{formatCurrency(voucher.paid_amount)}</DetailRow>
              ) : null}
              <DetailRow label="Berlaku sampai">
                {formatVoucherExpiryDate(voucher.expiry_date)}
              </DetailRow>
              {voucher.void_reason ? (
                <DetailRow label="Alasan pembatalan">{voucher.void_reason}</DetailRow>
              ) : null}
              {voucher.order_id ? (
                <DetailRow label="Penjualan">
                  <Link href={voucherOrderPath(voucher)} className="underline underline-offset-4">
                    Lihat penjualan
                  </Link>
                </DetailRow>
              ) : null}
            </dl>

            <VoucherDetailLoader key={voucher.id} voucherId={voucher.id}>
              {({ sessions, history }) => (
                <>
                  <section className="rounded-xl bg-muted/50 p-4">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <h3 className="text-sm font-medium text-muted-foreground">Sesi</h3>
                      <span className="text-sm tabular-nums">
                        {sessionProgress(
                          sessions.filter((session) => session.redeemedAt).length,
                          sessions.length,
                        )}
                      </span>
                    </div>
                    <ul className="space-y-2">
                      {sessions.map((session) => (
                        <li
                          key={session.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background p-3"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium">
                              {session.position}. {session.name}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {session.duration} menit · {sessionState(session)}
                            </p>
                          </div>
                          {canRedeem && isBundle(voucher) && !session.redeemedAt ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              aria-label={`Tukarkan sesi ${session.position}: ${session.name}`}
                              onClick={() => onRedeem(voucher, session.id)}
                            >
                              Tukarkan
                            </Button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </section>

                  <section className="rounded-xl bg-muted/50 p-4">
                    <h3 className="mb-3 text-sm font-medium text-muted-foreground">Riwayat</h3>
                    {history.length === 0 ? (
                      <p className="text-sm text-muted-foreground">Belum ada riwayat.</p>
                    ) : (
                      <ol className="space-y-3">
                        {history.map((event) => (
                          <li key={event.id} className="border-l-2 border-border pl-3 text-sm">
                            <p className="font-medium">{voucherEventLabel(event.eventType)}</p>
                            {event.sessionName && isBundle(voucher) ? (
                              <p>
                                Sesi {event.sessionPosition}: {event.sessionName}
                              </p>
                            ) : null}
                            {event.oldExpiryDate && event.newExpiryDate ? (
                              <p>
                                {formatVoucherExpiryDate(event.oldExpiryDate)} →{" "}
                                {formatVoucherExpiryDate(event.newExpiryDate)}
                              </p>
                            ) : null}
                            {event.reason ? <p className="break-words">{event.reason}</p> : null}
                            {event.receiptKey ? (
                              <p className="text-xs break-all text-muted-foreground">
                                Nota {event.receiptKey}
                              </p>
                            ) : null}
                            <p className="text-xs text-muted-foreground">
                              {event.actorName} · {voucherSourceLabel(event.source)} ·{" "}
                              {formatJakartaOrderDateTime(event.occurredAt)}
                            </p>
                          </li>
                        ))}
                      </ol>
                    )}
                  </section>
                </>
              )}
            </VoucherDetailLoader>

            <DialogFooter>
              <Button variant="outline" onClick={onClose}>
                Tutup
              </Button>
              {canRedeem && !isBundle(voucher) ? (
                <Button onClick={() => onRedeem(voucher)}>Tukarkan</Button>
              ) : null}
            </DialogFooter>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
