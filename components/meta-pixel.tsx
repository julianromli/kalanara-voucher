"use client";

import { useEffect } from "react";
import {
  installFbqStub,
  loadFbeventsWhenIdle,
  type PixelWindow,
} from "@/lib/meta-pixel";

const META_PIXEL_ID =
  process.env.NEXT_PUBLIC_META_PIXEL_ID ?? "2002201520606043";

/**
 * Meta Pixel. The `fbq` queue stub is installed right after hydration so init
 * and PageView (and any later `fbq(...)` call) are queued immediately. The
 * 200 KB fbevents.js library is only fetched once the page has loaded and the
 * browser is idle, then it replays the queue. Events are delayed, not lost.
 */
export function MetaPixel() {
  useEffect(() => {
    if (!META_PIXEL_ID) return;

    const win = window as PixelWindow;
    if (installFbqStub(win)) {
      win.fbq?.("init", META_PIXEL_ID);
      win.fbq?.("track", "PageView");
    }

    return loadFbeventsWhenIdle(win, document);
  }, []);

  if (!META_PIXEL_ID) return null;

  return (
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
  );
}
