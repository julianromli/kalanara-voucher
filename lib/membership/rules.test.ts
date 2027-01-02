import { describe, expect, test } from "vitest";
import {
  birthdayOccurrence,
  birthdayWindow,
  followupStage,
  nextResetDate,
  rewardState,
  tierAtStamps,
  tierLabel,
} from "@/lib/membership/rules";

describe("membership rules", () => {
  test("maps stamp counts to the built-in tiers", () => {
    expect(tierAtStamps(-1).tier).toBe(0);
    expect(tierAtStamps(9).tier).toBe(0);
    expect(tierAtStamps(10).tier).toBe(1);
    expect(tierAtStamps(19).tier).toBe(1);
    expect(tierAtStamps(20).tier).toBe(2);
    expect(tierAtStamps(29).tier).toBe(2);
    expect(tierAtStamps(30).tier).toBe(3);
  });

  test("uses stored tiers and falls back when there are none", () => {
    const tiers = [
      { tier: 0, name: "Member", minStamps: 0, benefitLabel: null },
      { tier: 1, name: "Perunggu", minStamps: 8, benefitLabel: null },
    ];
    expect(tierAtStamps(8, tiers).name).toBe("Perunggu");
    expect(tierLabel(1, tiers)).toBe("Perunggu");
    expect(tierLabel(1, [])).toBe("Bronze");
    expect(tierLabel(9)).toBe("Gold");
  });

  test("moves 29 Feb forward to 28 Feb", () => {
    expect(nextResetDate("2024-02-29")).toBe("2025-02-28");
    expect(birthdayOccurrence("1992-02-29", 2025)).toBe("2025-02-28");
    expect(birthdayOccurrence("1992-02-29", 2024)).toBe("2024-02-29");
  });

  test("uses the birthday nearest to today when the window crosses the new year", () => {
    const window = birthdayWindow("1990-01-03", "2025-12-29");

    expect(window.occurrence).toBe("2026-01-03");
    expect(window.birthdayYear).toBe(2026);
    expect(window.windowStart).toBe("2025-12-27");
    expect(window.windowEnd).toBe("2026-01-10");
    expect(window.inWindow).toBe(true);
  });

  test("keeps the follow-up stage until the next stage starts", () => {
    expect(followupStage(29)).toBeNull();
    expect(followupStage(30)).toBe("day30");
    expect(followupStage(59)).toBe("day30");
    expect(followupStage(60)).toBe("day60");
    expect(followupStage(120)).toBe("day120");
    expect(followupStage(121)).toBe("day120");
  });

  test("hides a claim button when the reward is empty", () => {
    expect(
      rewardState({
        stampCount: 9,
        milestone: 10,
        name: "Treatment gratis",
        claimed: false,
      }),
    ).toBe("locked");
    expect(
      rewardState({
        stampCount: 10,
        milestone: 10,
        name: "Treatment gratis",
        claimed: false,
      }),
    ).toBe("ready");
    expect(
      rewardState({
        stampCount: 15,
        milestone: 15,
        name: null,
        claimed: false,
      }),
    ).toBe("unconfigured");
    expect(
      rewardState({
        stampCount: 10,
        milestone: 10,
        name: "Treatment gratis",
        claimed: true,
      }),
    ).toBe("claimed");
  });
});
