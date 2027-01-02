"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import QRCode from "react-qr-code";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCopied } from "@/hooks/use-copied";
import { registerMember } from "@/lib/actions/members";
import { formatLocalISODate, parseLocalISODate } from "@/lib/local-date";
import { displayUrl, firstName, jakartaDateISO } from "@/lib/membership/format";
import { whatsAppLink } from "@/lib/membership/templates";
import { memberCardUrl } from "@/lib/membership/urls";
import type { MemberSummary } from "@/lib/membership/summary";
// Motion: enter/exit animate via the shared ui/dialog (data-[state] animate-in/out), so nothing extra is needed here.

interface RegisterMemberDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialPhone?: string;
  onCreated: (summary: MemberSummary) => void;
  onOpenExisting: (memberId: string) => void;
}

export function RegisterMemberDialog({
  open,
  onOpenChange,
  initialPhone = "",
  onCreated,
  onOpenExisting,
}: RegisterMemberDialogProps) {
  // The form lives inside DialogContent, which unmounts on close, so every
  // open starts from a fresh form with the current initialPhone.
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <RegisterMemberForm
          initialPhone={initialPhone}
          onClose={() => onOpenChange(false)}
          onCreated={onCreated}
          onOpenExisting={onOpenExisting}
        />
      </DialogContent>
    </Dialog>
  );
}

interface RegisterMemberFormProps {
  initialPhone: string;
  onClose: () => void;
  onCreated: (summary: MemberSummary) => void;
  onOpenExisting: (memberId: string) => void;
}

function RegisterMemberForm({
  initialPhone,
  onClose,
  onCreated,
  onOpenExisting,
}: RegisterMemberFormProps) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState(initialPhone);
  const [birthDate, setBirthDate] = useState("");
  const [waConsent, setWaConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<{ memberId: string; name: string } | null>(null);
  const [registeredId, setRegisteredId] = useState<string | null>(null);
  const [created, setCreated] = useState<MemberSummary | null>(null);
  const [pending, setPending] = useState(false);
  const { copied, copy } = useCopied();

  const cardUrl = created ? safeCardUrl(created.cardToken) : "";
  const createdFirstName = created ? firstName(created.name) : "";
  const waHref = created && cardUrl
    ? whatsAppLink(created.phone, `Halo ${createdFirstName}, ini link kartu member Kalanara kamu: ${cardUrl}`)
    : null;

  return (
    <>
        <style>{`
          @media print {
            body * { visibility: hidden; }
            .print-member-card, .print-member-card * { visibility: visible; }
            .print-member-card {
              position: absolute;
              inset: 0;
              background: white;
              padding: 24px;
            }
            .no-print { display: none !important; }
          }
        `}</style>
        {created ? (
          <>
            <div className="print-member-card">
            <DialogHeader>
              <DialogTitle>{createdFirstName} udah jadi member</DialogTitle>
              <DialogDescription>
                Kirim link kartunya lewat WhatsApp biar {createdFirstName} bisa buka QR-nya kapan aja.
              </DialogDescription>
            </DialogHeader>
            <div className="flex gap-4 rounded-xl bg-muted/40 p-3">
              <div className="rounded-lg bg-white p-2">
                {cardUrl ? <QRCode value={cardUrl} size={112} /> : null}
              </div>
              <div className="min-w-0 space-y-2">
                <p className="text-sm font-medium">Link kartu member</p>
                <p className="truncate text-sm text-muted-foreground">{displayUrl(cardUrl)}</p>
                <div className="no-print flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!cardUrl}
                    onClick={() => void copy(cardUrl)}
                  >
                    {copied ? (
                      <>
                        <Check className="size-4" aria-hidden="true" />
                        Tersalin
                      </>
                    ) : (
                      "Salin"
                    )}
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => window.print()}>
                    Cetak
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Customer simpan link ini buat cek stamp dan tunjukin QR di kasir.
                </p>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Stamp pertama cuma kalau kunjungan hari ini walk-in.
            </p>
            </div>
            <div className="flex justify-end gap-2">
              {waHref ? (
                <Button type="button" variant="outline" asChild>
                  <a href={waHref} target="_blank" rel="noopener noreferrer">
                    Kirim link via WhatsApp
                  </a>
                </Button>
              ) : null}
              <Button
                type="button"
                onClick={() => {
                  onCreated(created);
                  onClose();
                }}
              >
                Tambah stamp pertama
              </Button>
            </div>
          </>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setPending(true);
              setError(null);
              setDuplicate(null);
              setRegisteredId(null);
              void registerMember({ name, phone, birthDate, waConsent }).then((result) => {
                setPending(false);
                if (result.status === "ok") {
                  setCreated(result.summary);
                  return;
                }
                if (result.status === "created") {
                  setRegisteredId(result.memberId);
                  return;
                }
                if (result.status === "duplicate") {
                  setDuplicate({ memberId: result.memberId, name: result.name });
                  return;
                }
                if (result.status === "member_too_young" || result.status === "invalid_birth_date") {
                  setError(result.message);
                  return;
                }
                if (result.status === "invalid") {
                  setError("Cek nama, nomor, dan tanggal lahir.");
                  return;
                }
                setError("Belum kedaftar. Koneksi putus.");
              }).catch(() => {
                setPending(false);
                setError("Belum kedaftar. Koneksi putus.");
              });
            }}
          >
            <DialogHeader>
              <DialogTitle>Daftar member baru</DialogTitle>
              <DialogDescription>
                Customer langsung dapat QR member dan link kartunya.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-4 space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="member-name">Nama panggilan</Label>
                <Input id="member-name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={40} autoComplete="off" />
                <p className="text-xs text-muted-foreground">Dipakai buat sapaan di WhatsApp.</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="member-phone">Nomor HP (WhatsApp)</Label>
                <Input
                  id="member-phone"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  inputMode="numeric"
                  autoComplete="tel-national"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="member-birth">Tanggal lahir</Label>
                <DatePicker
                  id="member-birth"
                  value={parseLocalISODate(birthDate)}
                  onChange={(date) => setBirthDate(date ? formatLocalISODate(date) : "")}
                  min={new Date(1900, 0, 1)}
                  max={parseLocalISODate(jakartaDateISO())}
                  placeholder="Pilih tanggal lahir"
                  required
                />
                <p className="text-xs text-muted-foreground">Buat diskon ulang tahun 25%. Cuma admin yang bisa ubah.</p>
              </div>
              <label className="flex items-start gap-2 text-sm">
                <Checkbox checked={waConsent} onCheckedChange={(value) => setWaConsent(value === true)} />
                <span>
                  Customer setuju dihubungi lewat WhatsApp
                  <span className="mt-1 block text-xs text-muted-foreground">
                    Buat pengingat treatment dan ucapan ulang tahun.
                  </span>
                </span>
              </label>
              {duplicate ? (
                <div className="space-y-2 text-sm text-destructive" role="alert">
                  <p>Nomor ini udah terdaftar{duplicate.name ? ` atas nama ${duplicate.name}` : ""}.</p>
                  {duplicate.memberId ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => onOpenExisting(duplicate.memberId)}
                    >
                      Buka kartu {duplicate.name ? firstName(duplicate.name) : "member"}
                    </Button>
                  ) : null}
                </div>
              ) : null}
              {registeredId ? (
                <div className="space-y-2 text-sm" role="status">
                  <p>Member kedaftar, tapi kartunya belum ke-load.</p>
                  <Button type="button" size="sm" onClick={() => onOpenExisting(registeredId)}>
                    Buka kartunya
                  </Button>
                </div>
              ) : null}
              {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Batal
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? "Mendaftarkan…" : "Daftarkan member"}
              </Button>
            </div>
          </form>
        )}
    </>
  );
}

function safeCardUrl(token: string): string {
  try {
    return memberCardUrl(token);
  } catch {
    return "";
  }
}
