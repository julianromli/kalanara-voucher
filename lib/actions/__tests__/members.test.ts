import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const { requireAdminPermissionMock, logAdminAuditMock, getAdminClientMock, headerState } =
  vi.hoisted(() => ({
    requireAdminPermissionMock: vi.fn(),
    logAdminAuditMock: vi.fn(),
    getAdminClientMock: vi.fn(),
    headerState: { ip: "203.0.113.20" },
  }));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": headerState.ip }),
}));

vi.mock("@/lib/auth/admin-rbac-server", () => ({
  requireAdminPermission: requireAdminPermissionMock,
  logAdminAudit: logAdminAuditMock,
}));

vi.mock("@/lib/supabase/admin", () => ({
  getAdminClient: getAdminClientMock,
}));

import { getMember, getSignupQr, listStampLog, redeemBirthday, registerMember, addPastStamp, addStamp, buildFollowupMessage, claimReward, correctStampDate, correctStampService, correctVoidStamp, listStampHistory, listMemberProfileAudit, listMembers, markFollowupSent, saveRewards, searchMembers, selfSignup, updateMember, voidStamp } from "@/lib/actions/members";
import { AdminPermission } from "@/lib/auth/admin-rbac";

const access = {
  userId: "11111111-1111-4111-8111-111111111111",
  email: "kasir@kalanaraspa.com",
  role: "STAFF" as const,
};

function mockClient(rpc: ReturnType<typeof vi.fn>, from = vi.fn()) {
  getAdminClientMock.mockReturnValue({ rpc, from });
}

describe("member actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    headerState.ip = "203.0.113.20";
    requireAdminPermissionMock.mockResolvedValue(access);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://voucher.kalanaraspa.com");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test("returns capped when the stamp count is already 30", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: { status: "capped", count: 30, reset_on: "2027-06-01" },
      error: null,
    });
    mockClient(rpc);

    const result = await addStamp({
      memberId: "22222222-2222-4222-8222-222222222222",
      serviceId: "33333333-3333-4333-8333-333333333333",
    });

    expect(result.status).toBe("capped");
    if (result.status !== "capped") return;
    expect(result.resetOn).toBe("2027-06-01");
    expect(requireAdminPermissionMock).toHaveBeenCalledWith(AdminPermission.MEMBERS_OPERATE);
    expect(logAdminAuditMock).not.toHaveBeenCalled();
  });

  test("returns needs_confirm for a second stamp on the same day", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: {
        status: "needs_confirm",
        service_name: "Body Massage 60 menit",
        created_at: "2026-11-18T03:12:00.000Z",
      },
      error: null,
    });
    mockClient(rpc);

    const result = await addStamp({
      memberId: "22222222-2222-4222-8222-222222222222",
      serviceId: "33333333-3333-4333-8333-333333333333",
    });

    expect(result.status).toBe("needs_confirm");
    if (result.status !== "needs_confirm") return;
    expect(result.serviceName).toBe("Body Massage 60 menit");
    expect(requireAdminPermissionMock).toHaveBeenCalledWith(AdminPermission.MEMBERS_OPERATE);
    expect(rpc).toHaveBeenCalledWith(
      "member_add_stamp",
      expect.objectContaining({ p_confirm_same_day: false }),
    );

    rpc.mockResolvedValue({
      data: { status: "ok", stamp_id: "55555555-5555-4555-8555-555555555555", count: 2 },
      error: null,
    });
    const confirmed = await addStamp({
      memberId: "22222222-2222-4222-8222-222222222222",
      serviceId: "33333333-3333-4333-8333-333333333333",
      confirmSameDay: true,
    });
    expect(confirmed.status).toBe("ok");
    expect(rpc).toHaveBeenCalledWith(
      "member_add_stamp",
      expect.objectContaining({ p_confirm_same_day: true }),
    );
    // A saved stamp sends the fresh card back with it.
    expect(rpc).toHaveBeenLastCalledWith("get_member_summary", {
      p_member_id: "22222222-2222-4222-8222-222222222222",
    });
  });

  test("stamps a seeded service whose id is not an RFC 4122 uuid", async () => {
    // Live ids for Deep Sleep, Me Time and 6 other seeded services fail the
    // version/variant check of z.string().uuid(); Postgres accepts them.
    const rpc = vi.fn().mockResolvedValue({
      data: { status: "ok", stamp_id: "55555555-5555-4555-8555-555555555555", count: 1 },
      error: null,
    });
    mockClient(rpc);

    const result = await addStamp({
      memberId: "be808d21-b0e8-47f7-a795-2cfb50cfd4cd",
      serviceId: "d0e1f2a3-b4c5-3d4e-7f8a-9b0c1d2e3f4a",
    });

    expect(result.status).toBe("ok");
    expect(rpc).toHaveBeenCalledWith(
      "member_add_stamp",
      expect.objectContaining({ p_service_id: "d0e1f2a3-b4c5-3d4e-7f8a-9b0c1d2e3f4a" }),
    );
  });

  test("still rejects a service id that is not hex", async () => {
    const rpc = vi.fn();
    mockClient(rpc);
    const result = await addStamp({
      memberId: "22222222-2222-4222-8222-222222222222",
      serviceId: "deep-sleep",
    });
    expect(result.status).toBe("invalid");
    expect(rpc).not.toHaveBeenCalled();
  });

  test("rejects a void after the server window", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: { status: "too_late" },
      error: null,
    });
    mockClient(rpc);

    const result = await voidStamp({
      stampId: "44444444-4444-4444-8444-444444444444",
    });

    expect(result.status).toBe("too_late");
    expect(requireAdminPermissionMock).toHaveBeenCalledWith(AdminPermission.MEMBERS_OPERATE);
  });

  test("returns already_claimed for a second claim", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: { status: "already_claimed" },
      error: null,
    });
    mockClient(rpc);

    const result = await claimReward({
      memberId: "22222222-2222-4222-8222-222222222222",
      milestone: 10,
      serviceName: "Body Massage 60 menit",
      expectedName: "Treatment gratis",
    });

    expect(result.status).toBe("already_claimed");
    expect(requireAdminPermissionMock).toHaveBeenCalledWith(AdminPermission.MEMBERS_OPERATE);
    expect(rpc).toHaveBeenCalledWith(
      "member_claim_reward_for_service",
      expect.objectContaining({ p_expected_name: "Treatment gratis" }),
    );
  });

  test("hides the card link when the phone is already registered", async () => {
    headerState.ip = "203.0.113.21";
    const rpc = vi.fn().mockResolvedValue({
      data: { status: "duplicate" },
      error: null,
    });
    const from = vi.fn(() => ({
      select: () => ({
        eq: () => ({
          is: () => ({
            maybeSingle: async () => ({ data: { id: "qr-1" }, error: null }),
          }),
        }),
      }),
    }));
    mockClient(rpc, from);

    const result = await selfSignup({
      qrToken: "ab".repeat(16),
      name: "Rina",
      phone: "081234564471",
      birthDate: "1994-08-14",
      waConsent: true,
      website: "",
    });

    expect(result).toEqual({ status: "duplicate" });
    expect(JSON.stringify(result)).not.toContain("member-1");
    expect(JSON.stringify(result)).not.toContain("/m/");
  });

  test("returns a success shape with no link when the honeypot is filled", async () => {
    headerState.ip = "203.0.113.22";
    mockClient(vi.fn(), vi.fn());

    const result = await selfSignup({
      qrToken: "cd".repeat(16),
      name: "Bot",
      phone: "081200000001",
      birthDate: "1990-01-01",
      waConsent: false,
      website: "https://spam.example",
    });

    expect(result).toEqual({ status: "ok" });
    expect(getAdminClientMock).not.toHaveBeenCalled();
  });

  test("reports a 15 minute wait when the same IP signs up too often", async () => {
    headerState.ip = "203.0.113.61";
    const rpc = vi.fn().mockResolvedValue({ data: { status: "retry" }, error: null });
    const from = vi.fn(() => ({
      select: () => ({
        eq: () => ({
          is: () => ({
            maybeSingle: async () => ({ data: { id: "qr-1" }, error: null }),
          }),
        }),
      }),
    }));
    mockClient(rpc, from);

    let result: Awaited<ReturnType<typeof selfSignup>> = { status: "invalid" };
    for (let attempt = 0; attempt < 6; attempt += 1) {
      result = await selfSignup({
        qrToken: "ab".repeat(16),
        name: "Rina",
        phone: `08121000000${attempt}`,
        birthDate: "1994-08-14",
        waConsent: false,
        website: "",
      });
    }

    expect(result).toEqual({ status: "rate_limited", retryAfterMinutes: 15 });
    expect(rpc).toHaveBeenCalledTimes(5);
  });

  test("reports a one hour wait when the same phone signs up too often", async () => {
    headerState.ip = "203.0.113.62";
    const rpc = vi.fn().mockResolvedValue({ data: { status: "retry" }, error: null });
    const from = vi.fn(() => ({
      select: () => ({
        eq: () => ({
          is: () => ({
            maybeSingle: async () => ({ data: { id: "qr-1" }, error: null }),
          }),
        }),
      }),
    }));
    mockClient(rpc, from);
    const input = {
      qrToken: "ef".repeat(16),
      name: "Rina",
      phone: "081299900001",
      birthDate: "1994-08-14",
      waConsent: false,
      website: "",
    };

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await selfSignup(input);
    }

    await expect(selfSignup(input)).resolves.toEqual({
      status: "rate_limited",
      retryAfterMinutes: 60,
    });
    expect(rpc).toHaveBeenCalledTimes(3);
  });

  test("returns reward_changed when the cashier expected a different reward", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: { status: "reward_changed", reward_name: "Totok wajah" },
      error: null,
    });
    mockClient(rpc);

    const result = await claimReward({
      memberId: "22222222-2222-4222-8222-222222222222",
      milestone: 5,
      serviceName: "Body Massage 60 menit",
      expectedName: "Totok gratis",
    });

    expect(result).toEqual({
      status: "reward_changed",
      claimId: null,
      rewardName: "Totok wajah",
      summary: null,
    });
    expect(logAdminAuditMock).not.toHaveBeenCalled();
  });

  test("returns the latest reward rows when a save hits a stale updated_at", async () => {
    const rpc = vi.fn((name: string) => {
      if (name === "member_save_rewards") {
        return Promise.resolve({
          data: { status: "conflict", milestone: 5 },
          error: null,
        });
      }
      return Promise.resolve({
        data: [{ milestone: 5, reached_count: 2 }],
        error: null,
      });
    });
    const from = vi.fn(() => ({
      select: () => ({
        order: async () => ({
          data: [
            {
              milestone: 5,
              name: "Totok wajah",
              note: "",
              updated_at: "2026-11-18T12:00:00.000Z",
            },
          ],
          error: null,
        }),
      }),
    }));
    mockClient(rpc, from);
    requireAdminPermissionMock.mockResolvedValue({ ...access, role: "ADMIN" as const });

    const result = await saveRewards({
      rows: [
        {
          milestone: 5,
          name: "Totok gratis",
          note: "",
          updatedAt: "2026-11-18T11:00:00.000Z",
        },
      ],
    });

    expect(result.status).toBe("conflict");
    if (result.status !== "conflict") return;
    expect(result.milestone).toBe(5);
    expect(result.rows).toEqual([
      {
        milestone: 5,
        name: "Totok wajah",
        note: "",
        updatedAt: "2026-11-18T12:00:00.000Z",
        reachedCount: 2,
      },
    ]);
    expect(logAdminAuditMock).not.toHaveBeenCalled();
  });

  test("checks one follow-up with member_followup_is_due", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
    const from = vi.fn(() => ({
      insert: async () => ({ error: null }),
    }));
    mockClient(rpc, from);

    const result = await markFollowupSent({
      memberId: "22222222-2222-4222-8222-222222222222",
      stage: "day30",
      anchorDate: "2026-10-19",
    });

    expect(result.status).toBe("ok");
    expect(rpc).toHaveBeenCalledWith(
      "member_followup_is_due",
      expect.objectContaining({
        p_member_id: "22222222-2222-4222-8222-222222222222",
        p_stage: "day30",
        p_anchor_date: "2026-10-19",
      }),
    );
    expect(rpc).not.toHaveBeenCalledWith("list_member_followups");
  });
});

describe("searchMembers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdminPermissionMock.mockResolvedValue(access);
  });

  function mockSearch({
    data = [],
    error = null,
  }: {
    data?: Array<{ id: string; name: string; phone: string; member_code: string }>;
    error?: unknown;
  } = {}) {
    const eq = vi.fn().mockResolvedValue({ data, error });
    const ilike = vi.fn().mockResolvedValue({ data, error });
    const from = vi.fn(() => ({
      select: () => ({
        limit: () => ({ eq, ilike }),
      }),
    }));
    mockClient(vi.fn(), from);
    return { eq, ilike, from };
  }

  test("finds dinda with a case-insensitive name search", async () => {
    const { eq, ilike } = mockSearch({
      data: [
        {
          id: "22222222-2222-4222-8222-222222222222",
          name: "Dinda Salsabilla",
          phone: "6282212347221",
          member_code: "7KQ2X9",
        },
      ],
    });

    const result = await searchMembers({ q: "dinda" });

    expect(requireAdminPermissionMock).toHaveBeenCalledWith(AdminPermission.MEMBERS_OPERATE);
    expect(ilike).toHaveBeenCalledWith("name", "%dinda%");
    expect(eq).not.toHaveBeenCalled();
    expect(result).toEqual({
      status: "ok",
      members: [
        {
          id: "22222222-2222-4222-8222-222222222222",
          name: "Dinda Salsabilla",
          phone: "6282212347221",
          memberCode: "7KQ2X9",
        },
      ],
    });
  });

  test("looks up a phone number exactly", async () => {
    const { eq, ilike } = mockSearch({
      data: [
        {
          id: "22222222-2222-4222-8222-222222222222",
          name: "Rina Maharani",
          phone: "6281234567890",
          member_code: "7KQ2X9",
        },
      ],
    });

    const result = await searchMembers({ q: "0812 3456 7890" });

    expect(eq).toHaveBeenCalledWith("phone", "6281234567890");
    expect(ilike).not.toHaveBeenCalled();
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.members).toHaveLength(1);
    expect(result.members[0]?.phone).toBe("6281234567890");
  });

  test("returns no rows for a one-letter query without hitting the database", async () => {
    const { from } = mockSearch();
    const result = await searchMembers({ q: "d" });
    expect(result).toEqual({ status: "ok", members: [] });
    expect(from).not.toHaveBeenCalled();
  });

  test("strips like wildcards from a name query", async () => {
    const { ilike } = mockSearch();
    await searchMembers({ q: "din%da_x" });
    expect(ilike).toHaveBeenCalledWith("name", "%dindax%");
  });
});

describe("listMembers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdminPermissionMock.mockResolvedValue(access);
  });

  const dbRow = (overrides: Record<string, unknown> = {}) => ({
    id: "22222222-2222-4222-8222-222222222222",
    name: "Dinda Salsabilla",
    phone: "6282212347221",
    effective_tier: 0,
    stamp_count: 9,
    last_visit_at: "2026-09-01T04:00:00+00:00",
    created_at: "2026-01-10T03:00:00+00:00",
    next_milestone: 10,
    next_reward_name: "Treatment gratis",
    wa_consent: true,
    ...overrides,
  });

  function mockListRpc(results: {
    list?: { data: unknown; error: unknown };
    followUp?: { data: unknown; error: unknown };
  }) {
    const rpc = vi.fn(async (name: string) => {
      if (name === "list_admin_members") return results.list ?? { data: [], error: null };
      if (name === "list_admin_member_follow_up") return results.followUp ?? { data: [], error: null };
      return { data: null, error: { message: `unexpected ${name}` } };
    });
    mockClient(rpc);
    return rpc;
  }

  test("requires MEMBERS_OPERATE and maps the database page and follow-up groups", async () => {
    const rpc = mockListRpc({
      list: { data: [{ ...dbRow(), total_count: 26, page: 2 }], error: null },
      followUp: {
        data: [
          { follow_up_group: "near", ...dbRow() },
          { follow_up_group: "frequent", ...dbRow({ id: "33333333-3333-4333-8333-333333333333", name: "Rina" }) },
        ],
        error: null,
      },
    });

    const result = await listMembers({ page: 2 });

    expect(requireAdminPermissionMock).toHaveBeenCalledWith(AdminPermission.MEMBERS_OPERATE);
    expect(rpc).toHaveBeenCalledWith("list_admin_members", {
      p_query: "",
      p_phone_exact: null,
      p_phone_fragments: [],
      p_tier: null,
      p_page: 2,
      p_page_size: 25,
    });
    expect(rpc).toHaveBeenCalledWith("list_admin_member_follow_up", {
      p_near_limit: 8,
      p_frequent_limit: 5,
    });
    expect(result).toEqual({
      status: "ok",
      page: expect.objectContaining({ page: 2, pageSize: 25, totalCount: 26, totalPages: 2 }),
      followUp: {
        nearReward: [expect.objectContaining({ name: "Dinda Salsabilla", stampCount: 9, nextRewardName: "Treatment gratis" })],
        frequent: [expect.objectContaining({ name: "Rina" })],
      },
    });
    if (result.status !== "ok") return;
    expect(result.page.rows[0]).toEqual({
      id: "22222222-2222-4222-8222-222222222222",
      name: "Dinda Salsabilla",
      phone: "6282212347221",
      effectiveTier: 0,
      tierName: "Member",
      stampCount: 9,
      lastVisitAt: "2026-09-01T04:00:00+00:00",
      createdAt: "2026-01-10T03:00:00+00:00",
      nextMilestone: 10,
      nextRewardName: "Treatment gratis",
      waConsent: true,
    });
  });

  test("passes search terms and tier to the database and skips follow-up when filtered", async () => {
    const rpc = mockListRpc({ list: { data: [], error: null } });

    const result = await listMembers({ query: " 0822-1234 ", tier: "2" });

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("list_admin_members", {
      p_query: "0822-1234",
      p_phone_exact: null,
      p_phone_fragments: ["628221234", "08221234"],
      p_tier: 2,
      p_page: 1,
      p_page_size: 25,
    });
    expect(result).toEqual({
      status: "ok",
      page: expect.objectContaining({ rows: [], page: 1, totalCount: 0 }),
      followUp: { nearReward: [], frequent: [] },
    });
  });

  test("fails closed when the list or the follow-up query errors", async () => {
    mockListRpc({ list: { data: null, error: { message: "boom" } } });
    expect(await listMembers()).toEqual({ status: "error" });

    mockListRpc({ followUp: { data: null, error: { message: "boom" } } });
    expect(await listMembers()).toEqual({ status: "error" });
  });
});

const MEMBER_ID = "22222222-2222-4222-8222-222222222222";

const managerAccess = {
  userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  email: "manager@kalanaraspa.com",
  role: "MANAGER" as const,
};

function summaryRpc(overrides: Record<string, unknown> = {}) {
  return {
    status: "ok",
    member: {
      id: MEMBER_ID,
      name: "Rina Maharani",
      phone: "6281234564471",
      birth_date: "1994-03-12",
      wa_consent: true,
      member_code: "7KQ2X9",
      card_token: "a".repeat(48),
      created_at: "2026-03-12T03:00:00Z",
      source: "cashier",
    },
    stamp_count: 4,
    reset_on: "2027-03-12",
    cycle_start: "2026-03-12",
    base_tier: 0,
    effective_tier: 0,
    rolled_cycles: 0,
    birthday: {
      eligible: false,
      redeemed: false,
      occurrence: "2027-03-12",
      window_start: "2027-03-09",
      window_end: "2027-03-15",
      birthday_year: 2027,
    },
    last_treatment: null,
    rewards: [],
    stamps: [],
    claims: [],
    birthday_redemptions: [],
    ...overrides,
  };
}

describe("updateMember", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdminPermissionMock.mockResolvedValue(managerAccess);
  });

  function mockProfile({
    write = { data: { status: "ok", fields: ["name"] }, error: null } as {
      data: { status: string; fields?: string[] } | null;
      error: { message?: string } | null;
    },
    summary = summaryRpc(),
  } = {}) {
    const rpc = vi.fn(async (name: string) => {
      if (name === "member_update_profile") return write;
      if (name === "get_member_summary") return { data: summary, error: null };
      throw new Error(`unexpected rpc ${name}`);
    });
    mockClient(rpc, vi.fn());
    return { rpc };
  }

  test("requires MEMBERS_SETTINGS and does not write when access is denied", async () => {
    const mocks = mockProfile();
    requireAdminPermissionMock.mockRejectedValueOnce(new Error("Forbidden"));

    await expect(
      updateMember({
        memberId: MEMBER_ID,
        name: "Rina",
        phone: "6281234564471",
        birthDate: "1994-03-12",
        waConsent: true,
      }),
    ).rejects.toThrow("Forbidden");

    expect(requireAdminPermissionMock).toHaveBeenCalledWith(AdminPermission.MEMBERS_SETTINGS);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  test("rejects an invalid name, phone, or birth date", async () => {
    const mocks = mockProfile();
    const base = {
      memberId: MEMBER_ID,
      name: "Rina Maharani",
      phone: "6281234564471",
      birthDate: "1994-03-12",
      waConsent: true,
    };

    expect(await updateMember({ ...base, name: "" })).toEqual({ status: "invalid" });
    expect(await updateMember({ ...base, name: "R".repeat(41) })).toEqual({ status: "invalid" });
    expect(await updateMember({ ...base, phone: "123" })).toEqual({ status: "invalid" });
    expect(await updateMember({ ...base, birthDate: "1994-13-40" })).toEqual({ status: "invalid" });
    expect(await updateMember({ ...base, birthDate: "2099-01-01" })).toEqual({ status: "invalid" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  test("returns a friendly message when the new phone is already used", async () => {
    mockProfile({ write: { data: { status: "duplicate" }, error: null } });
    const result = await updateMember({
      memberId: MEMBER_ID,
      name: "Rina Maharani",
      phone: "0812 3456 9999",
      birthDate: "1994-03-12",
      waConsent: true,
    });
    expect(result).toEqual({
      status: "duplicate",
      message: "Nomor ini sudah dipakai member lain",
    });
    expect(logAdminAuditMock).not.toHaveBeenCalled();
  });

  test("writes the profile and audit rows in one RPC and leaves stamps and cycle alone", async () => {
    const mocks = mockProfile({
      write: {
        data: { status: "ok", fields: ["name", "phone", "birth_date", "wa_consent"] },
        error: null,
      },
      summary: summaryRpc({
        member: {
          id: MEMBER_ID,
          name: "Rina M",
          phone: "6282212347221",
          birth_date: "1995-04-20",
          wa_consent: false,
          member_code: "7KQ2X9",
          card_token: "a".repeat(48),
          created_at: "2026-03-12T03:00:00Z",
          source: "cashier",
        },
      }),
    });

    const result = await updateMember({
      memberId: MEMBER_ID,
      name: "Rina M",
      phone: "0822 1234 7221",
      birthDate: "1995-04-20",
      waConsent: false,
    });

    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.summary.name).toBe("Rina M");
    expect(result.summary.phone).toBe("6282212347221");
    expect(result.summary.stampCount).toBe(4);
    expect(result.summary.cycleStart).toBe("2026-03-12");
    expect(result.summary.baseTier).toBe(0);

    expect(mocks.rpc).toHaveBeenCalledWith("member_update_profile", {
      p_member_id: MEMBER_ID,
      p_name: "Rina M",
      p_phone: "6282212347221",
      p_birth_date: "1995-04-20",
      p_wa_consent: false,
      p_changed_by: managerAccess.userId,
      p_changed_by_email: managerAccess.email,
      p_changed_by_role: "MANAGER",
    });
    expect(mocks.rpc.mock.calls.some((call) => call[0] === "members" || call[0] === "member_profile_audit")).toBe(false);
    expect(logAdminAuditMock).toHaveBeenCalledWith(
      managerAccess,
      expect.objectContaining({
        action: "membership.member_update",
        target: MEMBER_ID,
        details: { fields: ["name", "phone", "birth_date", "wa_consent"] },
      }),
    );
  });

  test("returns an error and does not log when the profile write RPC fails", async () => {
    const mocks = mockProfile({
      write: { data: null, error: { message: "audit table unavailable" } },
    });
    const result = await updateMember({
      memberId: MEMBER_ID,
      name: "Rina M",
      phone: "6281234564471",
      birthDate: "1994-03-12",
      waConsent: true,
    });
    expect(result).toEqual({ status: "error" });
    expect(mocks.rpc).toHaveBeenCalledWith(
      "member_update_profile",
      expect.objectContaining({ p_member_id: MEMBER_ID, p_name: "Rina M" }),
    );
    expect(logAdminAuditMock).not.toHaveBeenCalled();
  });

  test("does not log an audit when the RPC reports no changes", async () => {
    const mocks = mockProfile({ write: { data: { status: "unchanged" }, error: null } });
    const result = await updateMember({
      memberId: MEMBER_ID,
      name: "  Rina Maharani  ",
      phone: "081234564471",
      birthDate: "1994-03-12",
      waConsent: true,
    });
    expect(result.status).toBe("ok");
    expect(mocks.rpc).toHaveBeenCalledWith(
      "member_update_profile",
      expect.objectContaining({
        p_name: "Rina Maharani",
        p_phone: "6281234564471",
      }),
    );
    expect(logAdminAuditMock).not.toHaveBeenCalled();
  });
});

describe("listMemberProfileAudit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdminPermissionMock.mockResolvedValue(managerAccess);
  });

  test("requires MEMBERS_SETTINGS and returns mapped rows", async () => {
    const limit = vi.fn().mockResolvedValue({
      data: [
        {
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          field: "name",
          old_value: "Rina",
          new_value: "Rina M",
          changed_by_email: "manager@kalanaraspa.com",
          changed_by_role: "MANAGER",
          created_at: "2026-11-25T10:00:00Z",
        },
      ],
      error: null,
    });
    const from = vi.fn(() => ({
      select: () => ({
        eq: () => ({
          order: () => ({ limit }),
        }),
      }),
    }));
    mockClient(vi.fn(), from);

    const result = await listMemberProfileAudit(MEMBER_ID);
    expect(requireAdminPermissionMock).toHaveBeenCalledWith(AdminPermission.MEMBERS_SETTINGS);
    expect(result).toEqual({
      status: "ok",
      rows: [
        {
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          field: "name",
          oldValue: "Rina",
          newValue: "Rina M",
          changedByEmail: "manager@kalanaraspa.com",
          changedByRole: "MANAGER",
          createdAt: "2026-11-25T10:00:00Z",
        },
      ],
    });
  });
});

describe("stamp corrections", () => {
  const legacyStampId = "6c2f9b1e-0a4d-2c3b-1a2b-3c4d5e6f7a8b";
  const legacyServiceId = "a1b2c3d4-e5f6-0718-293a-4b5c6d7e8f90";
  const memberId = "22222222-2222-4222-8222-222222222222";
  const author = {
    p_changed_by: access.userId,
    p_changed_by_email: access.email,
    p_changed_by_role: access.role,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    requireAdminPermissionMock.mockResolvedValue(access);
  });

  test("void sends the author and optional reason, and accepts legacy seed ids", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: { status: "ok", member_id: memberId, count: 4, claims_kept: [] },
      error: null,
    });
    mockClient(rpc);

    const result = await correctVoidStamp({ stampId: legacyStampId, reason: "  salah member  " });

    expect(requireAdminPermissionMock).toHaveBeenCalledWith(AdminPermission.MEMBERS_OPERATE);
    expect(rpc).toHaveBeenCalledWith("member_correct_void_stamp", {
      p_stamp_id: legacyStampId,
      p_confirm_claimed: false,
      p_reason: "salah member",
      ...author,
    });
    expect(result).toMatchObject({ status: "ok", count: 4, claims: [] });
    expect(logAdminAuditMock).toHaveBeenCalledWith(
      access,
      expect.objectContaining({ action: "membership.stamp_correct_void", target: legacyStampId }),
    );
  });

  test("void returns the claimed rewards when it would drop below them", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: {
        status: "needs_confirm_claimed",
        count_after: 4,
        claims: [{ milestone: 5, reward_name: "Treatment gratis" }],
      },
      error: null,
    });
    mockClient(rpc);

    const result = await correctVoidStamp({ stampId: legacyStampId });

    expect(rpc.mock.calls[0][1]).toMatchObject({ p_reason: null, p_confirm_claimed: false });
    expect(result).toMatchObject({
      status: "needs_confirm_claimed",
      count: 4,
      claims: [{ milestone: 5, rewardName: "Treatment gratis" }],
    });
    expect(logAdminAuditMock).not.toHaveBeenCalled();
  });

  test("void with confirm passes it through", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: { status: "ok", member_id: memberId, count: 4, claims_kept: [{ milestone: 5, reward_name: "Treatment gratis" }] },
      error: null,
    });
    mockClient(rpc);

    const result = await correctVoidStamp({ stampId: legacyStampId, confirmClaimed: true });

    expect(rpc.mock.calls[0][1]).toMatchObject({ p_confirm_claimed: true });
    expect(result).toMatchObject({ claims: [{ milestone: 5, rewardName: "Treatment gratis" }] });
  });

  test("a past-period void reports the period and the level change", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: {
        status: "ok",
        member_id: memberId,
        count_after: 19,
        cycle_start: "2025-03-12",
        past_period: true,
        tier_before: 2,
        tier_after: 1,
        claims_kept: [],
      },
      error: null,
    });
    mockClient(rpc);

    const result = await correctVoidStamp({ stampId: legacyStampId, confirmClaimed: true });

    expect(result).toMatchObject({
      status: "ok",
      count: 19,
      cycleStart: "2025-03-12",
      pastPeriod: true,
      tierBefore: 2,
      tierAfter: 1,
    });
  });

  test("a stamp added into a past period reports that period", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: {
        status: "ok",
        member_id: memberId,
        count: 20,
        cycle_start: "2025-03-12",
        reset_on: "2026-03-12",
        past_period: true,
        tier_before: 1,
        tier_after: 2,
        opened_reward: null,
      },
      error: null,
    });
    mockClient(rpc);

    const result = await addPastStamp({ memberId, serviceId: legacyServiceId, visitDate: "2025-06-01" });

    expect(result).toMatchObject({ status: "ok", count: 20, pastPeriod: true, tierBefore: 1, tierAfter: 2, cycleStart: "2025-03-12" });
  });

  test("before_signup comes back as is", async () => {
    mockClient(vi.fn().mockResolvedValue({ data: { status: "before_signup", origin: "2025-03-12" }, error: null }));
    const result = await addPastStamp({ memberId, serviceId: legacyServiceId, visitDate: "2025-03-01" });
    expect(result.status).toBe("before_signup");
  });

  test("rejects a reason over 200 characters before calling the database", async () => {
    const rpc = vi.fn();
    mockClient(rpc);

    const result = await correctVoidStamp({ stampId: legacyStampId, reason: "x".repeat(201) });

    expect(result.status).toBe("invalid");
    expect(rpc).not.toHaveBeenCalled();
  });

  test("service change accepts legacy service ids", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: { status: "ok", member_id: memberId, service_name: "Deep Sleep" },
      error: null,
    });
    mockClient(rpc);

    const result = await correctStampService({ stampId: legacyStampId, serviceId: legacyServiceId });

    expect(rpc).toHaveBeenCalledWith("member_correct_stamp_service", {
      p_stamp_id: legacyStampId,
      p_service_id: legacyServiceId,
      p_reason: null,
      ...author,
    });
    expect(result).toMatchObject({ status: "ok", serviceName: "Deep Sleep" });
  });

  test("date change rejects an impossible calendar date", async () => {
    const rpc = vi.fn();
    mockClient(rpc);

    const result = await correctStampDate({ stampId: legacyStampId, visitDate: "2026-02-30" });

    expect(result.status).toBe("invalid");
    expect(rpc).not.toHaveBeenCalled();
  });

  test("date change passes period bounds back on outside_period", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: { status: "outside_period", cycle_start: "2026-03-12", reset_on: "2027-03-12" },
      error: null,
    });
    mockClient(rpc);

    const result = await correctStampDate({ stampId: legacyStampId, visitDate: "2026-01-02" });

    expect(rpc.mock.calls[0][1]).toMatchObject({ p_visit_date: "2026-01-02", p_confirm_same_day: false });
    expect(result).toMatchObject({ status: "outside_period", cycleStart: "2026-03-12", resetOn: "2027-03-12" });
    expect(logAdminAuditMock).not.toHaveBeenCalled();
  });

  test("add past stamp sends the date and confirm, returns the new count", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: { status: "ok", member_id: memberId, stamp_id: legacyStampId, count: 6, service_name: "Me Time" },
      error: null,
    });
    mockClient(rpc);

    const result = await addPastStamp({
      memberId,
      serviceId: legacyServiceId,
      visitDate: "2026-11-20",
      confirmSameDay: true,
      reason: "kelupaan",
    });

    expect(rpc).toHaveBeenCalledWith("member_add_past_stamp", {
      p_member_id: memberId,
      p_service_id: legacyServiceId,
      p_visit_date: "2026-11-20",
      p_confirm_same_day: true,
      p_reason: "kelupaan",
      ...author,
    });
    expect(result).toMatchObject({ status: "ok", count: 6 });
    expect(logAdminAuditMock).toHaveBeenCalledWith(
      access,
      expect.objectContaining({ action: "membership.stamp_add_past" }),
    );
  });

  test("a database error becomes a plain error status", async () => {
    mockClient(vi.fn().mockResolvedValue({ data: null, error: { message: "boom" } }));

    const result = await addPastStamp({ memberId, serviceId: legacyServiceId, visitDate: "2026-11-20" });

    expect(result.status).toBe("error");
  });

  test("history is parsed and gated to MEMBERS_OPERATE", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: {
        status: "ok",
        cycle_start: "2026-03-12",
        reset_on: "2027-03-12",
        today: "2026-11-26",
        stamps: [],
        audit: [],
      },
      error: null,
    });
    mockClient(rpc);

    const result = await listStampHistory(memberId);

    expect(requireAdminPermissionMock).toHaveBeenCalledWith(AdminPermission.MEMBERS_OPERATE);
    expect(rpc).toHaveBeenCalledWith("list_member_stamp_history", { p_member_id: memberId });
    expect(result).toMatchObject({ status: "ok", history: { cycleStart: "2026-03-12" } });
  });

  test("add past stamp returns the existing stamp on a same-day clash and logs nothing", async () => {
    mockClient(
      vi.fn().mockResolvedValue({
        data: { status: "needs_confirm", service_name: "Deep Sleep", created_at: "2026-11-20T03:00:00Z" },
        error: null,
      }),
    );

    const result = await addPastStamp({ memberId, serviceId: legacyServiceId, visitDate: "2026-11-20" });

    expect(result).toMatchObject({ status: "needs_confirm", serviceName: "Deep Sleep" });
    expect(logAdminAuditMock).not.toHaveBeenCalled();
  });

  test("service and date corrections write the admin audit log on success", async () => {
    mockClient(
      vi.fn()
        .mockResolvedValueOnce({ data: { status: "ok", member_id: memberId, service_name: "Me Time" }, error: null })
        .mockResolvedValueOnce({ data: { status: "ok", member_id: memberId, visit_date: "2026-11-19" }, error: null }),
    );

    await correctStampService({ stampId: legacyStampId, serviceId: legacyServiceId });
    await correctStampDate({ stampId: legacyStampId, visitDate: "2026-11-19", confirmSameDay: true });

    expect(logAdminAuditMock).toHaveBeenNthCalledWith(
      1,
      access,
      expect.objectContaining({ action: "membership.stamp_correct_service", target: legacyStampId }),
    );
    expect(logAdminAuditMock).toHaveBeenNthCalledWith(
      2,
      access,
      expect.objectContaining({ action: "membership.stamp_correct_date", target: legacyStampId }),
    );
  });

  test("rejects ids that are not 8-4-4-4-12 hex before calling the database", async () => {
    const rpc = vi.fn();
    mockClient(rpc);

    expect((await correctVoidStamp({ stampId: "not-a-uuid" })).status).toBe("invalid");
    expect((await correctStampService({ stampId: legacyStampId, serviceId: "1" })).status).toBe("invalid");
    expect((await correctStampDate({ stampId: "x", visitDate: "2026-11-19" })).status).toBe("invalid");
    expect((await addPastStamp({ memberId: "x", serviceId: legacyServiceId, visitDate: "2026-11-19" })).status).toBe("invalid");
    expect((await listStampHistory("x")).status).toBe("error");
    expect(rpc).not.toHaveBeenCalled();
  });

  test("history returns not_found for a missing member", async () => {
    mockClient(vi.fn().mockResolvedValue({ data: { status: "not_found" }, error: null }));

    expect((await listStampHistory(memberId)).status).toBe("not_found");
  });
});

describe("buildFollowupMessage after a stamp void", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdminPermissionMock.mockResolvedValue(access);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://voucher.kalanaraspa.com");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function mockFollowup(summary: Record<string, unknown>) {
    const rpc = vi.fn(async (name: string) => {
      if (name === "get_member_summary") return { data: summary, error: null };
      throw new Error(`unexpected rpc ${name}`);
    });
    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const from = vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }));
    mockClient(rpc, from);
  }

  const claimed30 = [5, 10, 15, 20, 25, 30].map((milestone) => ({
    milestone,
    name: `Reward ${milestone}`,
    claim_id: milestone === 30 ? "dddddddd-dddd-4ddd-8ddd-dddddddddddd" : null,
  }));

  test("does not call the period full when the last reward was claimed before a void", async () => {
    mockFollowup(summaryRpc({ stamp_count: 26, rewards: claimed30 }));

    const result = await buildFollowupMessage({ memberId: MEMBER_ID, stage: "day60" });

    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.text).toContain("Stamp kamu sekarang 26, reward periode ini sudah diklaim semua.");
    expect(result.text).not.toContain("penuh");
  });

  test("a custom template with {sisa} does not say penuh below 30 stamps", async () => {
    mockFollowup(summaryRpc({ stamp_count: 26, rewards: claimed30 }));
    getAdminClientMock.mockReturnValue({
      rpc: vi.fn(async () => ({ data: summaryRpc({ stamp_count: 26, rewards: claimed30 }), error: null })),
      from: vi.fn(() => ({
        select: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({ data: { value: "Sisa stamp: {sisa}." }, error: null }),
          }),
        }),
      })),
    });

    const result = await buildFollowupMessage({ memberId: MEMBER_ID, stage: "day60" });

    if (result.status !== "ok") throw new Error(result.status);
    expect(result.text).toBe("Sisa stamp: nggak ada.");
  });

  test("skips a claimed reward above the count", async () => {
    const rewards = claimed30.map((reward) =>
      reward.milestone === 5 ? { ...reward, claim_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee" } : { ...reward, claim_id: null },
    );
    mockFollowup(summaryRpc({ stamp_count: 4, rewards }));

    const result = await buildFollowupMessage({ memberId: MEMBER_ID, stage: "day60" });

    if (result.status !== "ok") throw new Error(result.status);
    expect(result.text).toContain("tinggal 6 lagi buat Reward 10");
  });
});

describe("membership structure", () => {
  type Result = { data?: unknown; error?: unknown; count?: number };
  const SERVICE_ID = "d0e1f2a3-b4c5-3d4e-7f8a-9b0c1d2e3f4a";
  const child = `${new Date().getUTCFullYear() - 8}-01-01`;
  const profile = { name: "Rina", phone: "081234564471", birthDate: "1994-03-12", waConsent: false };
  const tooYoung = {
    status: "member_too_young",
    message: "Usia member minimal 12 tahun. Cek lagi tanggal lahirnya.",
  };
  let selects: Record<string, string>;

  /** `tables[name]` answers reads; `tables[name + ":insert"]` answers inserts. */
  function fakeDb(tables: Record<string, Result>, rpcs: Record<string, Result> = {}) {
    selects = {};
    const from = vi.fn((table: string) => {
      let key = table;
      const answer = (extra: Result = {}) => Promise.resolve({ data: null, error: null, ...(tables[key] ?? extra) });
      const chain: Record<string, unknown> = {
        select: (columns: string) => {
          selects[table] ??= columns;
          return chain;
        },
        insert: () => {
          key = `${table}:insert`;
          return chain;
        },
        range: (start: number) => (start > 0 ? Promise.resolve({ data: [], error: null }) : answer({ data: [] })),
        maybeSingle: () => answer(),
        single: () => answer(),
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
          answer({ data: [] }).then(resolve, reject),
      };
      for (const method of ["eq", "is", "in", "gte", "lte", "not", "order", "limit"]) chain[method] = () => chain;
      return chain;
    });
    const rpc = vi.fn(async (name: string) => ({ data: null, error: null, ...rpcs[name] }));
    mockClient(rpc, from);
    return rpc;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    requireAdminPermissionMock.mockResolvedValue(managerAccess);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://voucher.kalanaraspa.com");
  });
  afterEach(() => vi.unstubAllEnvs());

  test("claims and redeems by service id", async () => {
    const rpc = fakeDb({}, {
      member_claim_reward_for_service: { data: { status: "invalid_service" } },
      member_redeem_birthday_for_service: { data: { status: "not_in_window" } },
    });

    const claim = await claimReward({ memberId: MEMBER_ID, milestone: 5, serviceId: SERVICE_ID, expectedName: "Totok" });
    expect(claim.status).toBe("invalid_service");
    expect(rpc).toHaveBeenCalledWith("member_claim_reward_for_service", {
      p_member_id: MEMBER_ID,
      p_milestone: 5,
      p_service_id: SERVICE_ID,
      p_service_name: null,
      p_admin_id: managerAccess.userId,
      p_expected_name: "Totok",
    });

    await redeemBirthday({ memberId: MEMBER_ID, serviceId: SERVICE_ID });
    expect(rpc).toHaveBeenCalledWith("member_redeem_birthday_for_service", {
      p_member_id: MEMBER_ID,
      p_service_id: SERVICE_ID,
      p_service_name: null,
      p_admin_id: managerAccess.userId,
    });

    expect(await redeemBirthday({ memberId: MEMBER_ID, serviceId: "totok" })).toEqual({ status: "invalid" });
    expect(await redeemBirthday({ memberId: MEMBER_ID })).toEqual({ status: "invalid" });
  });

  test("registration enforces the configured minimum age", async () => {
    fakeDb({ "members:insert": { data: { id: MEMBER_ID } } });
    expect(await registerMember({ ...profile, birthDate: child })).toEqual(tooYoung);

    fakeDb({ app_settings: { data: { member_min_age_years: 6 } }, "members:insert": { data: { id: MEMBER_ID } } });
    expect((await registerMember({ ...profile, birthDate: child })).status).toBe("created");
  });

  test("maps the database birth date errors", async () => {
    const error = { code: "23514", message: "member_too_young", details: "Minimum age is 12 years." };
    fakeDb({ "members:insert": { error } }, { member_update_profile: { error } });
    expect(await registerMember(profile)).toEqual(tooYoung);
    expect(await updateMember({ memberId: MEMBER_ID, ...profile })).toEqual(tooYoung);

    fakeDb({ "members:insert": { error: { code: "23514", message: "invalid_birth_date" } } });
    expect((await registerMember(profile)).status).toBe("invalid_birth_date");
  });

  test("a profile edit checks age only when the birth date changes", async () => {
    const rpc = fakeDb(
      { members: { data: { birth_date: child } } },
      { member_update_profile: { data: { status: "ok", fields: ["name"] } } },
    );
    expect((await updateMember({ memberId: MEMBER_ID, ...profile, birthDate: child })).status).toBe("saved");
    rpc.mockClear();
    expect(await updateMember({ memberId: MEMBER_ID, ...profile, birthDate: child.replace("01-01", "01-02") })).toEqual(tooYoung);
    expect(rpc).not.toHaveBeenCalled();
  });

  test("self sign-up enforces the minimum age", async () => {
    headerState.ip = "203.0.113.99";
    const rpc = fakeDb(
      { member_signup_qr: { data: { id: "qr-1" } } },
      { member_self_signup: { error: { code: "23514", message: "member_too_young" } } },
    );
    const input = { qrToken: "ab".repeat(16), ...profile, phone: "081299990001" };
    expect(await selfSignup({ ...input, birthDate: child })).toEqual(tooYoung);
    expect(rpc).not.toHaveBeenCalled();
    expect(await selfSignup(input)).toEqual(tooYoung);
  });

  test("the summary takes level names from member_tiers, with a fallback", async () => {
    const rpcs = { get_member_summary: { data: summaryRpc({ effective_tier: 2 }) } };
    fakeDb({ member_tiers: { data: [{ tier: 2, name: "Perak", min_stamps: 20, benefit_label: "diskon 7%" }] } }, rpcs);
    expect(await getMember(MEMBER_ID)).toMatchObject({ summary: { tierName: "Perak", benefitLabel: "diskon 7%" } });

    fakeDb({ member_tiers: { error: { message: "down" } } }, rpcs);
    expect(await getMember(MEMBER_ID)).toMatchObject({ summary: { tierName: "Silver", benefitLabel: "diskon 5%*" } });
  });

  test("the stamp log reads actor names and period starts", async () => {
    fakeDb({
      member_stamps: {
        data: [{
          id: "s1", member_id: MEMBER_ID, visit_date: "2026-12-01", service_name: "Totok",
          created_by: "actor-1", created_at: "2026-12-01T03:00:00Z", voided_at: null,
          member_periods: { starts_on: "2026-03-12" },
        }],
      },
      members: { data: [{ id: MEMBER_ID, name: "Rina", phone: "6281234564471" }] },
      actors: { data: [{ id: "actor-1", display_name: "Sari Kasir" }] },
    });
    const result = await listStampLog();
    expect(result).toMatchObject({ page: { rows: [{ recordedBy: "Sari Kasir", cycleStart: "2026-03-12" }] } });
    expect(selects.member_stamps).not.toContain("cycle_start");
    expect(selects.admins).toBeUndefined();
  });

  test("sign-up counts come from member_status", async () => {
    fakeDb({
      member_signup_qr: { data: { id: "qr-1", token: "ab".repeat(16), created_at: "2026-12-01T00:00:00Z" } },
      members: { data: [{ id: MEMBER_ID, name: "Rina", created_at: "2026-12-01T00:00:00Z" }], count: 1 },
      member_status: { data: [{ member_id: MEMBER_ID, stamp_count: 4 }] },
    });
    expect(await getSignupQr()).toMatchObject({ status: "ok", recent: [{ stampCount: 4 }] });
    expect(selects.member_stamps).toBeUndefined();
  });
});
