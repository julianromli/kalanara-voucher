import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { render } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { FBEVENTS_SRC, type PixelWindow } from "@/lib/meta-pixel";

const { pathnameMock, scriptMock } = vi.hoisted(() => ({
  pathnameMock: vi.fn(() => "/"),
  scriptMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({ usePathname: pathnameMock }));
vi.mock("next/script", () => ({
  default: (props: { src: string; strategy: string }) => {
    scriptMock(props);
    return null;
  },
}));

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

function queued() {
  return win.fbq!.queue.map((entry) => Array.from(entry as ArrayLike<unknown>));
}

beforeEach(() => {
  delete win.fbq;
  delete win._fbq;
  pathnameMock.mockReturnValue("/");
  scriptMock.mockClear();
});

afterEach(() => {
  delete process.env.NEXT_PUBLIC_META_PIXEL_ID;
});

describe("MetaPixel", () => {
  test("queues init and PageView at once and hands fbevents.js to next/script lazyOnload", async () => {
    const MetaPixel = await loadComponent("999");
    render(<MetaPixel />);

    expect(queued()).toEqual([
      ["init", "999"],
      ["track", "PageView"],
    ]);
    expect(scriptMock).toHaveBeenCalledWith(
      expect.objectContaining({ src: FBEVENTS_SRC, strategy: "lazyOnload" })
    );
  });

  test("tracks a PageView for each client-side route change", async () => {
    const MetaPixel = await loadComponent("999");
    const view = render(<MetaPixel />);

    pathnameMock.mockReturnValue("/voucher/svc-1");
    view.rerender(<MetaPixel />);

    expect(queued()).toEqual([
      ["init", "999"],
      ["track", "PageView"],
      ["track", "PageView"],
    ]);
  });

  test("does not init or track twice when remounted on the same page", async () => {
    const MetaPixel = await loadComponent("999");

    const first = render(<MetaPixel />);
    first.unmount();
    render(<MetaPixel />);

    expect(win.fbq!.queue).toHaveLength(2);
  });

  test("renders nothing and loads nothing when the pixel id is empty", async () => {
    const MetaPixel = await loadComponent("");
    const { container } = render(<MetaPixel />);

    expect(container).toBeEmptyDOMElement();
    expect(win.fbq).toBeUndefined();
    expect(scriptMock).not.toHaveBeenCalled();
  });

  test("keeps the noscript tracking pixel in server markup", async () => {
    const MetaPixel = await loadComponent("999");

    expect(renderToStaticMarkup(<MetaPixel />)).toContain(
      "https://www.facebook.com/tr?id=999&amp;ev=PageView&amp;noscript=1"
    );
  });
});
