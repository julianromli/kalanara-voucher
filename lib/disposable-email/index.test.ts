import { describe, expect, test } from "vitest";

import {
  isDisposableEmailAddress,
  isDisposableEmailDomain,
} from "@/lib/disposable-email";

describe("isDisposableEmailAddress", () => {
  test.each([
    "jisejocev@mailinator.com",
    "JISEJOCEV@MAILINATOR.COM",
    "  someone@mailinator.com  ",
    "a@guerrillamail.com",
    "a@yopmail.com",
  ])("blocks %s", (email) => {
    expect(isDisposableEmailAddress(email)).toBe(true);
  });

  test("blocks a subdomain of a disposable domain", () => {
    expect(isDisposableEmailDomain("inbox.mailinator.com")).toBe(true);
  });

  test.each([
    "tri@gmail.com",
    "tri@yahoo.co.id",
    "tri@outlook.com",
    "tri@icloud.com",
    "owner@kalanaraspa.com",
  ])("allows %s", (email) => {
    expect(isDisposableEmailAddress(email)).toBe(false);
  });

  test("ignores values that are not addresses", () => {
    expect(isDisposableEmailAddress("")).toBe(false);
    expect(isDisposableEmailAddress("mailinator.com")).toBe(false);
    expect(isDisposableEmailAddress("tri@")).toBe(false);
  });

  test("a bare ending is never treated as disposable", () => {
    expect(isDisposableEmailDomain("com")).toBe(false);
  });
});
