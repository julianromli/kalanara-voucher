import { describe, expect, test } from "vitest";
import { btnLightClassName } from "./btn-light";

describe("btnLightClassName", () => {
  test("uses tokens that already ship in production CSS, not a custom class", () => {
    expect(btnLightClassName).not.toMatch(/(^|\s)btn-light(\s|$)/);
    expect(btnLightClassName).toContain("inline-flex");
    expect(btnLightClassName).toContain("items-center");
    expect(btnLightClassName).toContain("whitespace-nowrap");
    expect(btnLightClassName).toContain("bg-background");
    expect(btnLightClassName).toContain("text-primary");
    expect(btnLightClassName).toContain("border-primary/20");
    expect(btnLightClassName).toContain("active:scale-[0.97]");
    expect(btnLightClassName).toContain("focus-visible:outline");
    expect(btnLightClassName).toContain("(pointer:fine)");
    expect(btnLightClassName).toContain("color-mix(in_oklch,var(--primary)_8%,var(--background))");
    expect(btnLightClassName).toContain("color-mix(in_oklch,var(--primary)_14%,var(--background))");
  });
});
