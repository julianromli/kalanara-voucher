import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { render } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { FBEVENTS_SRC, type PixelWindow } from "@/lib/meta-pixel";

const win = window as PixelWindow;

async function loadComponent(pixelId?: string) {
  vi.resetModules();
  if (pixelId === undefined) {
    delete process.env.NEXT_PUBLIC_META_PIXEL_ID;
  } else {
    process.env.NEXT_PUBLIC_META_PIXEL_ID = pixelId;
  }
  return (await import("@/components/meta-pixel")).MetaPixel;
}

beforeEach(() => {
  delete win.fbq;
  delete win._fbq;
  document.head.innerHTML = "";
});

afterEach(() => {
  delete process.env.NEXT_PUBLIC_META_PIXEL_ID;
});

describe("MetaPixel", () => {
  test("queues init and PageView immediately but loads fbevents.js only when idle", async () => {
    let idleRun: () => void = () => {};
    win.requestIdleCallback = ((cb: () => void) => {
      idleRun = cb;
      return 1;
    }) as unknown as typeof win.requestIdleCallback;

    const MetaPixel = await loadComponent("999");
    render(<MetaPixel />);

    expect(
      win.fbq!.queue.map((entry) => Array.from(entry as ArrayLike<unknown>))
    ).toEqual([
      ["init", "999"],
      ["track", "PageView"],
    ]);
    expect(document.head.querySelector(`script[src="${FBEVENTS_SRC}"]`)).toBeNull();

    idleRun();
    expect(document.head.querySelector(`script[src="${FBEVENTS_SRC}"]`)).not.toBeNull();
  });

  test("does not init or track twice when remounted", async () => {
    win.requestIdleCallback = (() => 1) as unknown as typeof win.requestIdleCallback;
    const MetaPixel = await loadComponent("999");

    const first = render(<MetaPixel />);
    first.unmount();
    render(<MetaPixel />);

    expect(win.fbq!.queue).toHaveLength(2);
  });

  test("renders nothing and loads nothing when the pixel id is empty", async () => {
    const idle = vi.fn();
    win.requestIdleCallback = idle as unknown as typeof win.requestIdleCallback;

    const MetaPixel = await loadComponent("");
    const { container } = render(<MetaPixel />);

    expect(container).toBeEmptyDOMElement();
    expect(win.fbq).toBeUndefined();
    expect(idle).not.toHaveBeenCalled();
  });

  test("keeps the noscript tracking pixel in server markup", async () => {
    const MetaPixel = await loadComponent("999");

    expect(renderToStaticMarkup(<MetaPixel />)).toContain(
      "https://www.facebook.com/tr?id=999&amp;ev=PageView&amp;noscript=1"
    );
  });
});
