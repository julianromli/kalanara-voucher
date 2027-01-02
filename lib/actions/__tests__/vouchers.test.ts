import { beforeEach, describe, expect, test, vi } from "vitest";
import { AdminPermission } from "@/lib/auth/admin-rbac";
import { createFakeDb } from "@/lib/admin/__tests__/fake-db";

const mocks = vi.hoisted(() => ({
  requireAdminPermission: vi.fn(),
  logAdminAudit: vi.fn(),
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
  getAdminClient: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidateTag: mocks.revalidateTag,
  revalidatePath: mocks.revalidatePath,
}));
vi.mock("@/lib/auth/admin-rbac-server", () => ({
  requireAdminPermission: mocks.requireAdminPermission,
  logAdminAudit: mocks.logAdminAudit,
}));
vi.mock("@/lib/supabase/admin", () => ({ getAdminClient: mocks.getAdminClient }));

import * as actions from "@/lib/actions/vouchers";

const ID = "11111111-1111-4111-8111-111111111111";
const SESSION = "22222222-2222-4222-8222-222222222222";
const CODE = "KSP-2027-ABCD1234";
let db: ReturnType<typeof createFakeDb>;

const answer = (name: string, data: unknown) => {
  db.results[`rpc:${name}`] = { data };
};

beforeEach(() => {
  vi.clearAllMocks();
  db = createFakeDb();
  mocks.getAdminClient.mockReturnValue(db);
  mocks.requireAdminPermission.mockResolvedValue({
    userId: "admin-1",
    email: "owner@kalanaraspa.com",
    role: "SUPER_ADMIN",
  });
});

describe("voucher reads", () => {
  test("lists from voucher_overview with the stored status and snapshot", async () => {
    db.results.voucher_overview = {
      data: [{ id: ID, code: CODE, status: "VOIDED", list_amount: 500000, is_redeemed: false, expiry_date: "2999-01-01" }],
      count: 1,
    };
    const page = await actions.getVouchersPage({ page: 1, query: "", filter: "VOIDED" });
    expect(page.rows[0]).toMatchObject({ id: ID, status: "VOIDED", amount: 500000 });
    expect(db.callsFor("voucher_overview")).toEqual(
      expect.arrayContaining([["is", "archived_at", null], ["eq", "status", "VOIDED"]]),
    );
  });

  test("the archive filter shows only archived vouchers", async () => {
    db.results.voucher_overview = { data: [], count: 0 };
    await actions.getVouchersPage({ page: 1, query: "", filter: "ARCHIVED" });
    const calls = db.callsFor("voucher_overview");
    expect(calls).toContainEqual(["not", "archived_at", "is", null]);
    expect(calls.some(([method]) => method === "eq" || method === "is")).toBe(false);
  });

  test("loads sessions and history", async () => {
    db.results.voucher_sessions = {
      data: [{ id: SESSION, position: 1, treatment_name: "Facial", duration: 60, redeemed_at: "t", actor: { display_name: "Sari" } }],
    };
    db.results.voucher_history = {
      data: [{ id: "e1", event_type: "redeemed", occurred_at: "t", source: "panel", actor_name: "Sari", reason: null, receipt_key: "N1", old_expiry_date: null, new_expiry_date: null, session_position: 1, treatment_name: "Facial" }],
    };
    const detail = await actions.getVoucherDetail(ID);
    expect(detail.sessions).toEqual([
      { id: SESSION, position: 1, name: "Facial", duration: 60, redeemedAt: "t", redeemedBy: "Sari" },
    ]);
    expect(detail.history[0]).toMatchObject({ eventType: "redeemed", actorName: "Sari", receiptKey: "N1", sessionName: "Facial" });
    expect(db.callsFor("voucher_history")).toContainEqual(["order", "seq", { ascending: false }]);
  });
});

describe("voucher actions", () => {
  test("redeems the chosen session as the signed-in admin", async () => {
    answer("redeem_voucher", { status: "ok", voucher_id: ID, code: CODE, session_id: SESSION, treatment_name: "Facial", session_count: 3, remaining_sessions: 2 });
    await expect(actions.redeemVoucher(" ksp-2027-abcd1234 ", SESSION)).resolves.toEqual({
      success: true,
      message: "Sesi Facial berhasil ditukarkan. Sisa 2 dari 3 sesi.",
    });
    expect(mocks.requireAdminPermission).toHaveBeenCalledWith(AdminPermission.VOUCHERS_MANAGE);
    expect(db.rpc).toHaveBeenCalledWith("redeem_voucher", {
      p_code: CODE, p_actor_id: "admin-1", p_source: "admin", p_session_id: SESSION,
    });
    expect(mocks.logAdminAudit).toHaveBeenCalledWith(expect.anything(), {
      action: "voucher.redeem", target: ID, details: { code: CODE, sessionId: SESSION },
    });
    expect(mocks.revalidateTag).toHaveBeenCalledWith("dashboard-stats", "max");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/vouchers", "page");
  });

  test("extends, voids and archives through their RPCs", async () => {
    for (const name of ["extend_voucher", "void_voucher", "set_voucher_archived"]) answer(name, { status: "ok" });

    expect((await actions.extendVoucher(ID, 30)).success).toBe(true);
    expect(db.rpc).toHaveBeenCalledWith("extend_voucher", { p_voucher_id: ID, p_days: 30, p_actor_id: "admin-1" });

    expect((await actions.voidVoucher(ID, "  Salah beli ")).success).toBe(true);
    expect(db.rpc).toHaveBeenCalledWith("void_voucher", { p_voucher_id: ID, p_actor_id: "admin-1", p_reason: "Salah beli" });
    await actions.voidVoucher(ID);
    expect(db.rpc).toHaveBeenLastCalledWith("void_voucher", { p_voucher_id: ID, p_actor_id: "admin-1", p_reason: null });

    expect((await actions.setVoucherArchived(ID, false)).message).toBe("Voucher dikeluarkan dari arsip.");
    expect(db.rpc).toHaveBeenLastCalledWith("set_voucher_archived", { p_voucher_id: ID, p_archived: false, p_actor_id: "admin-1" });
  });

  test.each([
    ["redeem_voucher", "voided", () => actions.redeemVoucher(CODE), "Voucher sudah dibatalkan."],
    ["redeem_voucher", "already_redeemed", () => actions.redeemVoucher(CODE, SESSION), "Sesi ini sudah pernah ditukarkan."],
    ["extend_voucher", "invalid", () => actions.extendVoucher(ID, 900), "Perpanjangan harus antara 1 dan 365 hari."],
    ["set_voucher_archived", "still_active", () => actions.setVoucherArchived(ID, true), "Voucher yang masih aktif tidak bisa diarsipkan."],
    ["void_voucher", "???", () => actions.voidVoucher(ID), "Gagal membatalkan voucher."],
  ])("maps %s %s without auditing", async (name, status, run, message) => {
    answer(name, { status });
    await expect(run()).resolves.toEqual({ success: false, message });
    expect(mocks.logAdminAudit).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  test("rejects malformed input before the database", async () => {
    expect((await actions.voidVoucher("nope")).success).toBe(false);
    expect((await actions.voidVoucher(ID, "x".repeat(201))).success).toBe(false);
    expect((await actions.redeemVoucher(CODE, "nope")).success).toBe(false);
    expect((await actions.extendVoucher(ID, 1.5)).success).toBe(false);
    expect(db.rpc).not.toHaveBeenCalled();
  });

  test("checks permission first", async () => {
    mocks.requireAdminPermission.mockRejectedValue(new Error("Forbidden"));
    await expect(actions.setVoucherArchived(ID, true)).rejects.toThrow("Forbidden");
    await expect(actions.getVoucherDetail(ID)).rejects.toThrow("Forbidden");
    expect(mocks.getAdminClient).not.toHaveBeenCalled();
  });

  test("exposes neither voucher creation nor deletion", () => {
    expect(actions).not.toHaveProperty("createVoucher");
    expect(actions).not.toHaveProperty("deleteVoucher");
  });
});
