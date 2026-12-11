"use client";

import { useEffect } from "react";
import {
  buildProductEventParams,
  trackPixelEvent,
  type PixelWindow,
} from "@/lib/meta-pixel";

interface TrackViewContentProps {
  id: string;
  name: string;
  price: number;
}

/** Fires one Meta ViewContent event for the package shown on this page. */
export function TrackViewContent({ id, name, price }: TrackViewContentProps) {
  useEffect(() => {
    trackPixelEvent(
      window as PixelWindow,
      "ViewContent",
      buildProductEventParams({ id, name, price })
    );
  }, [id, name, price]);

  return null;
}
