import { describe, expect, test } from "vitest";
import { normalizeIndonesianPhone } from "@/lib/phone";

describe("normalizeIndonesianPhone", () => {
  test.each([
    ["0812-3456-7890", "6281234567890"],
    ["+62 812 3456 7890", "6281234567890"],
    ["6281234567890", "6281234567890"],
    ["81234567890", "6281234567890"],
    ["+1 (555) 010-9999", "15550109999"],
    ["", ""],
  ])("%s -> %s", (input, expected) => {
    expect(normalizeIndonesianPhone(input)).toBe(expected);
  });
});
