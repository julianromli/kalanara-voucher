import { createHash } from "node:crypto";
import { afterEach, describe, expect, test, vi } from "vitest";
import { getEmailIdempotencyKey, renderVoucherEmailHtml } from "@/lib/email/voucher-email";

const delivery = {
  orderId: "o1",
  voucherCode: "KSPV-001",
  recipientEmail: "r@example.com",
  recipientName: "Dias <b>",
  senderName: "Tri & co",
  senderMessage: 'Selamat "ya"',
  serviceName: "Balinese Massage",
  serviceDuration: 60,
  amount: 450000,
  expiryDate: "2027-01-01T00:00:00.000Z",
};

describe("voucher email template", () => {
  afterEach(() => vi.unstubAllEnvs());

  // The order flow keys Resend's 24h idempotency on a hash of this HTML. If
  // the bytes change, a retry right after deploy goes out as a second email.
  // Update this pin when the template changes intentionally.
  test("formats the expiry in unambiguous Indonesian and keeps a stable HTML pin", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://voucher.example.com");
    vi.stubEnv("VOUCHER_PDF_LINK_SECRET", "test-link-secret");
    const html = renderVoucherEmailHtml(delivery);
    expect(html).toContain("1 Januari 2027");
    expect(html).not.toContain("January 1");
    expect(createHash("sha256").update(html).digest("hex")).toBe(
      "64106f2ac02e0f857244f3aca8ee0ab2b09c3df3226efec0d2d9b71cb50164f5"
    );
    expect(getEmailIdempotencyKey(delivery, html)).toMatch(/^voucher-email-[a-f0-9]{64}$/);
  });
});
