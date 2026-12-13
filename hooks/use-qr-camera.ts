"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";

export type QrCameraState = "idle" | "starting" | "live" | "blocked";

interface UseQrCameraOptions {
  /**
   * Called with each newly decoded QR value. The same value is not reported
   * again while it stays in view. Return `false` to leave the value
   * unaccepted, so the next decode of it is reported again.
   */
  onDetect: (value: string) => boolean | void;
  /** Start the camera as soon as the component mounts. */
  autoStart?: boolean;
  /** Minimum gap between two decodes. */
  intervalMs?: number;
  /** A value is reported again after it has been out of view this long. */
  forgetAfterMs?: number;
  videoConstraints?: MediaTrackConstraints;
}

interface DetectedBarcode {
  rawValue: string;
}

interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcode[]>;
}

interface BarcodeDetectorConstructor {
  new (options: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}

type Decoder = (video: HTMLVideoElement) => Promise<string | null>;

/** Longest edge of the frame handed to jsQR; smaller is faster and still reads a card QR. */
const JSQR_MAX_EDGE = 480;

async function createNativeDecoder(): Promise<Decoder | null> {
  const Detector = (globalThis as { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector;
  if (!Detector) return null;
  try {
    const formats = (await Detector.getSupportedFormats?.()) ?? ["qr_code"];
    if (!formats.includes("qr_code")) return null;
    const detector = new Detector({ formats: ["qr_code"] });
    return async (video) => {
      const codes = await detector.detect(video);
      return codes[0]?.rawValue || null;
    };
  } catch {
    return null;
  }
}

async function createJsQrDecoder(): Promise<Decoder> {
  const { default: jsQR } = await import("jsqr");
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  return async (video) => {
    if (!context || !video.videoWidth) return null;
    const scale = Math.min(1, JSQR_MAX_EDGE / video.videoWidth);
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));
    // Resizing clears the canvas, so only do it when the stream size changes.
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    context.drawImage(video, 0, 0, width, height);
    const image = context.getImageData(0, 0, width, height);
    return jsQR(image.data, width, height, { inversionAttempts: "dontInvert" })?.data || null;
  };
}

async function createDecoder(): Promise<Decoder> {
  return (await createNativeDecoder()) ?? createJsQrDecoder();
}

/**
 * Camera + QR decoding shared by the public voucher scanner and the admin
 * member scanner. Render `<video ref={videoRef} playsInline muted />` at all
 * times (hide it while the camera is off) so the stream has somewhere to go.
 */
export function useQrCamera({
  onDetect,
  autoStart = false,
  intervalMs = 150,
  forgetAfterMs = 800,
  videoConstraints = { facingMode: "environment" },
}: UseQrCameraOptions) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const generationRef = useRef(0);
  const constraintsRef = useRef(videoConstraints);
  // Built on first use (native detector or lazily imported jsQR) and kept.
  const decoderRef = useRef<Promise<Decoder> | null>(null);
  const [state, setState] = useState<QrCameraState>(autoStart ? "starting" : "idle");
  const [error, setError] = useState<string | null>(null);

  const releaseStream = useCallback(() => {
    generationRef.current += 1;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const stop = useCallback(() => {
    releaseStream();
    setState("idle");
  }, [releaseStream]);

  /** Resolves with an error message when the camera could not start. */
  const start = useCallback(async (): Promise<string | null> => {
    releaseStream();
    const generation = generationRef.current;
    setState("starting");
    setError(null);
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: constraintsRef.current });
      if (generation !== generationRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return null;
      }
      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play();
      }
      if (generation !== generationRef.current) return null;
      setState("live");
      return null;
    } catch (err) {
      if (generation !== generationRef.current) return null;
      stream?.getTracks().forEach((track) => track.stop());
      if (streamRef.current === stream) streamRef.current = null;
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      setState("blocked");
      return message;
    }
  }, [releaseStream]);

  useEffect(() => {
    if (!autoStart) return;
    // Deferred a tick so a StrictMode remount doesn't ask for the camera twice.
    const timeout = window.setTimeout(() => void start(), 0);
    return () => window.clearTimeout(timeout);
  }, [autoStart, start]);

  // Always release the camera when the component goes away.
  useEffect(() => releaseStream, [releaseStream]);

  // Turn the camera off while the tab is hidden (light off, no background
  // decoding) and back on when the user returns. A blocked or idle camera
  // stays as it is.
  const onVisibilityChange = useEffectEvent((paused: { current: boolean }) => {
    if (document.hidden) {
      if (state !== "live" && state !== "starting") return;
      paused.current = true;
      releaseStream();
      setState("starting");
      return;
    }
    if (paused.current) {
      paused.current = false;
      void start();
    }
  });
  useEffect(() => {
    const paused = { current: false };
    const listener = () => onVisibilityChange(paused);
    document.addEventListener("visibilitychange", listener);
    return () => document.removeEventListener("visibilitychange", listener);
  }, []);

  const reportDetection = useEffectEvent((value: string) => onDetect(value));

  useEffect(() => {
    if (state !== "live") return;
    let cancelled = false;
    let timeout: number | undefined;
    let lastValue = "";
    let lastSeenAt = 0;

    const loop = async () => {
      decoderRef.current ??= createDecoder();
      const decode = await decoderRef.current;
      const tick = async () => {
        if (cancelled) return;
        const video = videoRef.current;
        if (video && video.readyState >= video.HAVE_ENOUGH_DATA) {
          let value: string | null = null;
          try {
            value = await decode(video);
          } catch {
            value = null;
          }
          if (cancelled) return;
          const now = Date.now();
          if (value) {
            lastSeenAt = now;
            if (value !== lastValue && reportDetection(value) !== false) {
              lastValue = value;
            }
          } else if (now - lastSeenAt > forgetAfterMs) {
            lastValue = "";
          }
        }
        if (!cancelled) timeout = window.setTimeout(tick, intervalMs);
      };
      await tick();
    };
    void loop();

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [state, intervalMs, forgetAfterMs]);

  return { videoRef, state, error, start, stop };
}
