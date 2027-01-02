// Paths under `public/` that `lib/pdf.ts` reads with `fs` on the server.
// Vercel serves `public/` from its CDN and does not copy it into serverless
// functions, so `next.config.ts` adds these files to the trace of every route
// that renders the voucher PDF. Keep both lists in sync with `lib/pdf.ts`.
export const VOUCHER_PDF_BACKGROUND_PATH = "/voucher/voucher-pdf-bg.webp";
export const VOUCHER_PDF_LOGO_PATH = "/voucher/logo.png";

export const VOUCHER_PDF_FONT_PATHS = {
  regular: "/fonts/PlusJakartaSans-Regular.ttf",
  bold: "/fonts/PlusJakartaSans-Bold.ttf",
} as const;

export const VOUCHER_PDF_SERVER_ASSETS = [
  VOUCHER_PDF_BACKGROUND_PATH,
  VOUCHER_PDF_LOGO_PATH,
  ...Object.values(VOUCHER_PDF_FONT_PATHS),
];

// Routes that render the PDF directly or through voucher delivery: the Scalev
// webhook, checkout, public status reconciliation and manual completion in
// the admin purchases page all email vouchers in-process
// (lib/payment/voucher-service.ts).
export const VOUCHER_PDF_SERVER_ROUTES = [
  // The trace key keeps the (protected) route group.
  "/admin/**/purchases",
  "/api/admin/vouchers/resend",
  "/api/orders/public-status",
  "/api/scalev/create-payment",
  "/api/scalev/webhook",
  "/api/vouchers/pdf",
];
