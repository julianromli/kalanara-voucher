"use client";

import { useEffect, useEffectEvent } from "react";
import { Camera, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useQrCamera } from "@/hooks/use-qr-camera";
import { Input } from "@/components/ui/input";
import { formatBuyerPhone } from "@/lib/admin/buyer-phone";
import { isLookupPhonePrefixVisible, isMemberNameQuery, parseMemberScan } from "@/lib/membership/scan";
import { tryAppBaseUrl } from "@/lib/membership/urls";
import { memberInitials } from "@/lib/membership/format";

export interface MemberNameHit {
  id: string;
  name: string;
  phone: string;
  memberCode: string;
}

interface MemberScanPanelProps {
  onScan: (value: string) => void;
  status: "idle" | "found" | "rejected" | "not_found" | "loading";
  statusName?: string;
  manualValue: string;
  onManualChange: (value: string) => void;
  onManualSubmit: () => void;
  nameResults?: MemberNameHit[];
  nameStatus?: "idle" | "searching" | "empty";
  onPickNameResult?: (memberId: string) => void;
}

export function MemberScanPanel({
  onScan,
  status,
  statusName,
  manualValue,
  onManualChange,
  onManualSubmit,
  nameResults = [],
  nameStatus = "idle",
  onPickNameResult,
}: MemberScanPanelProps) {
  const {
    videoRef,
    state: cameraState,
    start: startCamera,
  } = useQrCamera({
    autoStart: true,
    // While a lookup is running, leave the code unaccepted so it is read again.
    onDetect: (value) => {
      if (status === "loading") return false;
      onScan(value);
    },
  });

  // Barcode wedge scanners type the card URL and press Enter.
  const onWedgeScan = useEffectEvent((value: string) => {
    if (status !== "loading") onScan(value);
  });

  useEffect(() => {
    let buffer = "";
    let lastAt = 0;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      const typing =
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);
      if (typing) return;
      const now = Date.now();
      if (now - lastAt > 80) buffer = "";
      lastAt = now;
      if (event.key === "Enter") {
        const parsed = parseMemberScan(buffer, {
          appUrl: tryAppBaseUrl() || undefined,
          origin: window.location.origin,
        });
        if (parsed.kind === "token" || parsed.kind === "phone" || parsed.kind === "code") {
          event.preventDefault();
          onWedgeScan(buffer);
        }
        buffer = "";
        return;
      }
      if (event.key.length === 1) buffer += event.key;
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const showPhonePrefix = isLookupPhonePrefixVisible(manualValue);
  const nameQuery = isMemberNameQuery(manualValue);

  return (
    <div className="flex flex-col gap-4">
      <div className="relative aspect-[5/4] overflow-hidden rounded-xl bg-neutral-950 text-white">
        <video ref={videoRef} className="h-full w-full object-cover" playsInline muted />
        <div className="pointer-events-none absolute inset-6">
          <span className="absolute top-0 left-0 size-8 rounded-tl-md border-t-2 border-l-2" />
          <span className="absolute top-0 right-0 size-8 rounded-tr-md border-t-2 border-r-2" />
          <span className="absolute bottom-0 left-0 size-8 rounded-bl-md border-b-2 border-l-2" />
          <span className="absolute right-0 bottom-0 size-8 rounded-br-md border-r-2 border-b-2" />
          <span className="motion-safe:animate-pulse absolute top-1/2 right-2 left-2 h-px -translate-y-1/2 bg-white/70" />
        </div>
        {cameraState !== "live" ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
            <Camera className="size-6 text-white/80" aria-hidden="true" />
            <p className="text-sm font-medium">
              {cameraState === "blocked" ? "Kamera belum diizinkan" : "Menyalakan kamera"}
            </p>
            {cameraState === "blocked" ? (
              <>
                <p className="text-xs text-white/70">
                  Klik ikon kamera di address bar, pilih Izinkan, terus muat ulang.
                </p>
                <Button type="button" size="sm" variant="secondary" onClick={() => void startCamera()}>
                  <RotateCcw className="size-4" />
                  Coba lagi
                </Button>
              </>
            ) : null}
          </div>
        ) : (
          <p className="absolute inset-x-0 bottom-3 text-center text-xs text-white/80">
            Arahkan QR member ke kamera
          </p>
        )}
        {status === "found" && statusName ? (
          <div className="absolute inset-x-0 top-4 flex justify-center">
            <p className="rounded-full bg-success px-3 py-1 text-xs font-medium text-success-foreground" role="status">
              {statusName} ketemu
            </p>
          </div>
        ) : null}
        {status === "rejected" ? (
          <div className="absolute inset-x-0 top-4 flex justify-center px-4">
            <p className="rounded-full bg-destructive px-3 py-1 text-center text-xs font-medium text-white" role="alert">
              QR ini bukan kartu member Kalanara
            </p>
          </div>
        ) : null}
      </div>

      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          onManualSubmit();
        }}
      >
        <label htmlFor="member-phone-search" className="text-sm font-medium">
          Cari nama atau nomor HP
        </label>
        <div className="flex gap-2">
          <div className="flex h-9 min-w-0 flex-1 items-center rounded-md border border-input bg-background shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
            {showPhonePrefix ? (
              <span className="pl-3 text-sm text-muted-foreground" aria-hidden="true">+62</span>
            ) : null}
            <Input
              id="member-phone-search"
              value={manualValue}
              onChange={(event) => onManualChange(event.target.value)}
              inputMode={showPhonePrefix ? "numeric" : nameQuery ? "text" : "url"}
              autoComplete={showPhonePrefix ? "tel-national" : "off"}
              spellCheck={nameQuery ? false : undefined}
              className="h-9 border-0 shadow-none focus-visible:ring-0"
              aria-label="Nama atau nomor HP member"
            />
          </div>
          <Button type="submit" variant="outline" disabled={status === "loading"}>
            {status === "loading" ? "Mencari…" : "Cari"}
          </Button>
        </div>
        {status === "not_found" ? (
          <p className="text-sm text-destructive" role="alert">
            Nomor ini belum terdaftar.
          </p>
        ) : null}
        {nameStatus === "empty" ? (
          <p className="text-sm text-destructive" role="alert">
            Nama ini belum terdaftar.
          </p>
        ) : null}
      </form>
      {nameResults.length > 0 ? (
        <ul className="-mx-2" aria-label="Hasil pencarian member">
          {nameResults.map((member) => (
            <li key={member.id}>
              <button
                type="button"
                onClick={() => onPickNameResult?.(member.id)}
                className="flex h-13 w-full items-center gap-3 rounded-lg px-2 text-left transition-colors outline-none hover:bg-muted/40 focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium">
                  {memberInitials(member.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{member.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {formatBuyerPhone(member.phone)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
