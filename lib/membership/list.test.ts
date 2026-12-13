import { describe, expect, test } from "vitest";
import { memberListQueryMatches, memberListSearchTerms } from "@/lib/membership/list";

const dinda = { name: "Dinda Salsabilla", phone: "6282212347221" };
const rina = { name: "Rina Maharani", phone: "6281234564471" };

function matching(query: string): string[] {
  return [dinda, rina].filter((row) => memberListQueryMatches(row, query)).map((row) => row.name);
}

describe("memberListQueryMatches", () => {
  test("an empty query matches everyone", () => {
    expect(matching("")).toEqual(["Dinda Salsabilla", "Rina Maharani"]);
    expect(matching("   ")).toEqual(["Dinda Salsabilla", "Rina Maharani"]);
  });

  test("finds dinda by name and by phone digits", () => {
    expect(matching("dinda")).toEqual(["Dinda Salsabilla"]);
    expect(matching("0822-1234-7221")).toEqual(["Dinda Salsabilla"]);
  });

  test("matches local 08, +62, 62, and 8 phone prefixes against stored 62 numbers", () => {
    expect(matching("0822")).toEqual(["Dinda Salsabilla"]);
    expect(matching("+62 812")).toEqual(["Rina Maharani"]);
    expect(matching("62822")).toEqual(["Dinda Salsabilla"]);
    expect(matching("8123456")).toEqual(["Rina Maharani"]);
    expect(matching("4471")).toEqual(["Rina Maharani"]);
  });

  test("ignores phone fragments shorter than three digits", () => {
    expect(matching("12")).toEqual([]);
  });
});

describe("memberListSearchTerms", () => {
  test("passes the exact phone and the digit fragments to the database", () => {
    expect(memberListSearchTerms(" 0822-1234-7221 ")).toEqual({
      query: "0822-1234-7221",
      phoneExact: "6282212347221",
      phoneFragments: ["6282212347221", "082212347221"],
    });
    expect(memberListSearchTerms("dinda")).toEqual({
      query: "dinda",
      phoneExact: null,
      phoneFragments: [],
    });
    expect(memberListSearchTerms("")).toEqual({ query: "", phoneExact: null, phoneFragments: [] });
  });
});
