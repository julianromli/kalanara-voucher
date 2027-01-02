import { describe, expect, test } from "vitest";
import { memberAdminPath } from "@/lib/admin/buyer-member-match";

const MEMBER_ID = "22222222-2222-4222-8222-222222222222";

describe("memberAdminPath", () => {
  test("opens the member card from a query param", () => {
    expect(memberAdminPath(MEMBER_ID)).toBe(`/admin/members?member=${MEMBER_ID}`);
  });
});
