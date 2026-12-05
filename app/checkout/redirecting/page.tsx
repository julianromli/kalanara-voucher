import type { Metadata, Viewport } from "next";
import { Loader2 } from "lucide-react";

export const metadata: Metadata = {
  title: "Menyiapkan halaman pembayaran",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function PaymentRedirectingPage() {
  return (
    <div
      className="flex min-h-dvh items-center justify-center bg-background pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]"
    >
      <section
        className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8"
        role="status"
        aria-busy="true"
        aria-live="polite"
      >
        <p className="flex items-center gap-2 text-sm font-semibold text-primary">
          <Loader2
            className="size-4 shrink-0 animate-spin motion-reduce:animate-none"
            aria-hidden
          />
          Kalanara Spa
        </p>
        <h1 className="mt-4 text-xl font-semibold tracking-tight text-foreground">
          Menyiapkan halaman pembayaran
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Jangan tutup tab ini. Kami sedang mengarahkan kamu ke pembayaran.
        </p>
      </section>
    </div>
  );
}
