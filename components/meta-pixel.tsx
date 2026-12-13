"use client";

import { useEffect } from "react";
import Script from "next/script";
import { usePathname } from "next/navigation";
import { FBEVENTS_SRC, installFbqStub, type PixelWindow } from "@/lib/meta-pixel";

const META_PIXEL_ID =
  process.env.NEXT_PUBLIC_META_PIXEL_ID ?? "2002201520606043";

/**
 * The last path a PageView was sent for. Module scope so a StrictMode
 * re-run, or a remount when navigation crosses into the other marketing
 * layout, does not count the same page twice.
 */
let lastTrackedPath: string | null = null;

/**
 * Meta Pixel. The standard `fbq` queue stub is installed after hydration so
 * init, PageView and any later `fbq(...)` call are queued at once; next/script
 * fetches the 200 KB fbevents.js when the browser is idle after load, and it
 * replays the queue. A PageView is sent for every client-side route change.
 */
export function MetaPixel() {
  const pathname = usePathname();

  useEffect(() => {
    if (!META_PIXEL_ID) return;
    const win = window as PixelWindow;
    if (installFbqStub(win)) {
      win.fbq?.("init", META_PIXEL_ID);
    }
  }, []);

  useEffect(() => {
    if (!META_PIXEL_ID || pathname === lastTrackedPath) return;
    lastTrackedPath = pathname;
    (window as PixelWindow).fbq?.("track", "PageView");
  }, [pathname]);

  if (!META_PIXEL_ID) return null;

  return (
    <>
      <Script id="meta-pixel-fbevents" src={FBEVENTS_SRC} strategy="lazyOnload" />
      <noscript>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          height={1}
          width={1}
          style={{ display: "none" }}
          src={`https://www.facebook.com/tr?id=${META_PIXEL_ID}&ev=PageView&noscript=1`}
          alt=""
        />
      </noscript>
    </>
  );
}
