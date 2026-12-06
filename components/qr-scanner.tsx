"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import jsQR from "jsqr";
import { Camera, CameraOff, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

interface QRScannerProps {
  onScan: (code: string) => void;
  onError?: (error: string) => void;
}

export default function QRScanner({ onScan, onError }: QRScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animationRef = useRef<number | null>(null);

  const [isScanning, setIsScanning] = useState(false);
  const [hasPermission, setHasPermission] = useState<boolean | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const onScanRef = useRef(onScan);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  const stopScanning = useCallback(() => {
    if (animationRef.current) {
      cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setIsScanning(false);
  }, []);

  const startScanning = useCallback(async () => {
    setErrorMessage(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "environment",
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });

      streamRef.current = stream;
      setHasPermission(true);
      setIsScanning(true);

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play();
      }
    } catch (err) {
      console.error("Camera access error:", err);
      setHasPermission(false);
      const message =
        err instanceof Error
          ? err.message
          : "Unable to access camera. Please check permissions.";
      setErrorMessage(message);
      onError?.(message);
    }
  }, [onError]);

  useEffect(() => {
    if (isScanning) {
      const scanFrame = () => {
        const video = videoRef.current;
        const canvas = canvasRef.current;

        if (!video || !canvas || !isScanning) {
          return;
        }

        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) {
          return;
        }

        if (video.readyState === video.HAVE_ENOUGH_DATA) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          context.drawImage(video, 0, 0, canvas.width, canvas.height);

          const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(imageData.data, imageData.width, imageData.height, {
            inversionAttempts: "dontInvert",
          });

          if (code?.data) {
            const voucherCodePattern = /^KSP-\d{4}-[A-Z0-9]{8}$/;
            if (voucherCodePattern.test(code.data)) {
              stopScanning();
              onScanRef.current(code.data);
              return;
            }
          }
        }

        animationRef.current = requestAnimationFrame(scanFrame);
      };

      animationRef.current = requestAnimationFrame(scanFrame);
    }

    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, [isScanning, stopScanning]);

  useEffect(() => {
    return () => {
      stopScanning();
    };
  }, [stopScanning]);

  return (
    <div className="w-full max-w-md mx-auto">
      <div className="relative aspect-square bg-primary rounded-2xl overflow-hidden">
        {isScanning ? (
          <>
            <video
              ref={videoRef}
              className="w-full h-full object-cover"
              playsInline
              muted
            />
            <canvas ref={canvasRef} className="hidden" />

            {/* Scanning overlay */}
            <div className="absolute inset-0 pointer-events-none">
              {/* Corner markers */}
              <div className="absolute inset-8">
                <div className="absolute top-0 left-0 w-12 h-12 border-l-4 border-t-4 border-border rounded-tl-lg" />
                <div className="absolute top-0 right-0 w-12 h-12 border-r-4 border-t-4 border-border rounded-tr-lg" />
                <div className="absolute bottom-0 left-0 w-12 h-12 border-l-4 border-b-4 border-border rounded-bl-lg" />
                <div className="absolute bottom-0 right-0 w-12 h-12 border-r-4 border-b-4 border-border rounded-br-lg" />
              </div>

              {/* Scanning line animation */}
              <div className="absolute inset-8 overflow-hidden">
                <div className="qr-scan-line w-full h-1 bg-gradient-to-r from-transparent via-muted-foreground to-transparent" />
              </div>
            </div>

            {/* Stop button */}
            <button
              onClick={stopScanning}
              className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-destructive/90 backdrop-blur text-destructive-foreground px-6 py-2 rounded-full flex items-center gap-2 hover:bg-destructive transition-colors"
            >
              <CameraOff size={18} />
              Stop Scanning
            </button>
          </>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-8 text-center">
            {hasPermission === false ? (
              <>
                <CameraOff size={48} className="text-muted-foreground mb-4" />
                <p className="text-primary-foreground mb-2">Camera Access Denied</p>
                <p className="text-muted-foreground text-sm mb-6">
                  {errorMessage || "Please enable camera access in your browser settings."}
                </p>
                <Button
                  onClick={startScanning}
                  className="bg-primary hover:bg-primary/90 text-primary-foreground"
                >
                  <RefreshCw size={18} className="mr-2" />
                  Try Again
                </Button>
              </>
            ) : (
              <>
                <Camera size={48} className="text-muted-foreground mb-4" />
                <p className="text-primary-foreground mb-2">Scan QR Code</p>
                <p className="text-muted-foreground text-sm mb-6">
                  Point your camera at a voucher QR code to verify
                </p>
                <Button
                  onClick={startScanning}
                  className="bg-primary hover:bg-primary/90 text-primary-foreground"
                >
                  <Camera size={18} className="mr-2" />
                  Start Scanning
                </Button>
              </>
            )}
          </div>
        )}
      </div>

      <style jsx>{`
        @keyframes scan {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(calc(100% - 4px)); }
        }
        /* The sweep is movement, so it only runs when motion is allowed. */
        @media (prefers-reduced-motion: no-preference) {
          .qr-scan-line { animation: scan var(--duration-sweep) ease-in-out infinite; }
        }
      `}</style>
    </div>
  );
}
