import { beforeEach, describe, expect, test, vi } from "vitest";

const { selectMock, eqMock, maybeSingleMock } = vi.hoisted(() => ({
  selectMock: vi.fn(),
  eqMock: vi.fn(),
  maybeSingleMock: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  getAdminClient: () => ({
    from: () => ({
      select: (columns: string) => {
        selectMock(columns);
        return {
          eq: (...args: unknown[]) => {
            eqMock(...args);
            return { maybeSingle: maybeSingleMock };
          },
        };
      },
    }),
  }),
}));

import { getPublicVoucherLookupByCode, getVoucherByCode } from "@/lib/payment/voucher-reads";

const row = {
  code: "KSP-2027-ABCD1234",
  recipient_name: "Sari",
  expiry_date: "2999-01-01T00:00:00Z",
  is_redeemed: false,
  voided_at: null,
  amount: 500000,
  service_name: "Paket Lama",
  service_duration: 120,
  services: { name: "Paket Baru", duration: 90, image_url: null },
  voucher_sessions: [
    { id: "s2", position: 2, treatment_name: "Facial", duration: 60, redeemed_at: null },
    { id: "s1", position: 1, treatment_name: "Pijat", duration: 60, redeemed_at: "2027-01-01T00:00:00Z" },
  ],
};

describe("voucher reads", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    maybeSingleMock.mockResolvedValue({ data: row, error: null });
  });

  test("returns the sold service, status and ordered sessions", async () => {
    const lookup = await getPublicVoucherLookupByCode("ksp-2027-abcd1234");

    expect(eqMock).toHaveBeenCalledWith("code", "KSP-2027-ABCD1234");
    expect(lookup).toMatchObject({
      code: row.code,
      status: "ACTIVE",
      service: { name: "Paket Lama", duration: 120 },
    });
    expect(lookup?.sessions).toEqual([
      { position: 1, name: "Pijat", duration: 60, redeemed: true },
      { position: 2, name: "Facial", duration: 60, redeemed: false },
    ]);
  });

  test.each([
    [{ voided_at: "2027-01-01T00:00:00Z" }, "VOIDED"],
    [{ is_redeemed: true }, "REDEEMED"],
    [{ expiry_date: "2020-01-01T00:00:00Z" }, "EXPIRED"],
  ])("reports %j as %s", async (change, status) => {
    maybeSingleMock.mockResolvedValue({ data: { ...row, ...change }, error: null });
    await expect(getPublicVoucherLookupByCode(row.code)).resolves.toMatchObject({ status });
  });

  test("applies the snapshot to the full voucher and skips deprecated columns", async () => {
    const voucher = await getVoucherByCode(row.code);
    expect(voucher?.services).toMatchObject({ name: "Paket Lama", duration: 120 });
    expect(selectMock.mock.calls[0][0]).not.toContain("source_order_id");
    expect(selectMock.mock.calls[0][0]).toContain("voided_at");
  });

  test("returns null for a missing voucher or a failed read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
    await expect(getVoucherByCode(row.code)).resolves.toBeNull();
    await expect(getPublicVoucherLookupByCode(row.code)).resolves.toBeNull();
    maybeSingleMock.mockResolvedValue({ data: null, error: { message: "boom" } });
    await expect(getPublicVoucherLookupByCode(row.code)).resolves.toBeNull();
  });
});
