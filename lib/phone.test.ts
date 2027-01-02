import { describe, expect, test } from "vitest";
import { customerPhoneKey, isValidPhone, normalizeIndonesianPhone, parsePhone } from "@/lib/phone";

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

describe("isValidPhone", () => {
  test.each([
    ["6212345678", true],
    ["621234567890123", true],
    ["621234567", false],
    ["6212345678901234", false],
    ["12345678", true],
    ["123456789012345", true],
    ["1234567", false],
    ["1234567890123456", false],
    ["0812345678", false],
    ["+62812345678", false],
    ["", false],
    [null, false],
  ])("%s -> %s", (input, expected) => {
    expect(isValidPhone(input)).toBe(expected);
  });

  test("parsePhone normalizes before checking", () => {
    expect(parsePhone("0812-3456-7890")).toBe("6281234567890");
    expect(parsePhone("+65 8123 4567")).toBe("6581234567");
    expect(parsePhone("0812")).toBeNull();
    expect(parsePhone(undefined)).toBeNull();
  });
});

describe("customerPhoneKey", () => {
  test.each([
    ["0812 3456 7890", "6281234567890"],
    ["0062 812 3456 7890", "6281234567890"],
    ["+62 0812 3456 7890", "6281234567890"],
    ["0065 8123 4567", "6581234567"],
    ["", ""],
  ])("%s -> %s", (input, expected) => {
    expect(customerPhoneKey(input)).toBe(expected);
  });
});
