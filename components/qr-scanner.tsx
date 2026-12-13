"use client";

import { Camera, CameraOff, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useQrCamera } from "@/hooks/use-qr-camera";

interface QRScannerProps {
  onScan: (code: string) => void;
  onError?: (error: string) => void;
}

const VOUCHER_CODE_PATTERN = /^KSP-\d{4}-[A-Z0-9]{8}$/;

export default function QRScanner({ onScan, onError }: QRScannerProps) {
  const { videoRef, state, error, start, stop } = useQrCamera({
    onDetect: (value) => {
      if (!VOUCHER_CODE_PATTERN.test(value)) return;
      stop();
      onScan(value);
    },
  });

  const startScanning = async () => {
    const failure = await start();
    if (failure) onError?.(failure);
  };

  const isLive = state === "live";
  const isBlocked = state === "blocked";

  return (
    <div className="w-full max-w-md mx-auto">
      <div className="relative aspect-square bg-primary rounded-2xl overflow-hidden">
        {/* Always mounted so the stream has an element to attach to. */}
        <video
          ref={videoRef}
          className={isLive ? "w-full h-full object-cover" : "hidden"}
          playsInline
          muted
        />

        {isLive ? (
          <>
            <div className="absolute inset-0 pointer-events-none">
              <div className="absolute inset-8">
                <div className="absolute top-0 left-0 w-12 h-12 border-l-4 border-t-4 border-border rounded-tl-lg" />
                <div className="absolute top-0 right-0 w-12 h-12 border-r-4 border-t-4 border-border rounded-tr-lg" />
                <div className="absolute bottom-0 left-0 w-12 h-12 border-l-4 border-b-4 border-border rounded-bl-lg" />
                <div className="absolute bottom-0 right-0 w-12 h-12 border-r-4 border-b-4 border-border rounded-br-lg" />
              </div>

              <div className="absolute inset-8 overflow-hidden">
                <div className="qr-scan-line absolute inset-0">
                  <div className="h-1 w-full bg-gradient-to-r from-transparent via-muted-foreground to-transparent" />
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={stop}
              className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-destructive/90 backdrop-blur text-destructive-foreground px-6 py-2 rounded-full flex items-center gap-2 hover:bg-destructive transition-colors duration-150"
            >
              <CameraOff size={18} />
              Berhenti Memindai
            </button>
          </>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-8 text-center">
            {isBlocked ? (
              <>
                <CameraOff size={48} className="text-muted-foreground mb-4" />
                <p className="text-primary-foreground mb-2">Akses kamera ditolak</p>
                <p className="text-muted-foreground text-sm mb-6">
                  {error || "Izinkan akses kamera di pengaturan browser Anda."}
                </p>
                <Button
                  onClick={startScanning}
                  className="bg-primary hover:bg-primary/90 text-primary-foreground"
                >
                  <RefreshCw size={18} className="mr-2" />
                  Coba Lagi
                </Button>
              </>
            ) : (
              <>
                <Camera size={48} className="text-muted-foreground mb-4" />
                <p className="text-primary-foreground mb-2">Pindai Kode QR</p>
                <p className="text-muted-foreground text-sm mb-6">
                  Arahkan kamera ke kode QR voucher untuk verifikasi
                </p>
                <Button
                  onClick={startScanning}
                  disabled={state === "starting"}
                  className="bg-primary hover:bg-primary/90 text-primary-foreground"
                >
                  <Camera size={18} className="mr-2" />
                  {state === "starting" ? "Menyalakan kamera…" : "Mulai Memindai"}
                </Button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
