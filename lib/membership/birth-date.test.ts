import { describe, expect, test } from "vitest";
import { birthDateProblem, isBelowMinAge } from "@/lib/membership/birth-date";

describe("isBelowMinAge", () => {
  test("accepts the twelfth birthday and refuses the day before", () => {
    expect(isBelowMinAge("2015-01-02", 12, "2027-01-02")).toBe(false);
    expect(isBelowMinAge("2015-01-02", 12, "2027-01-01")).toBe(true);
  });

  test("moves 29 February to 28 February, like the database", () => {
    expect(isBelowMinAge("2016-02-29", 13, "2029-02-28")).toBe(false);
    expect(isBelowMinAge("2016-02-29", 13, "2029-02-27")).toBe(true);
  });
});

test("birthDateProblem reads only the birth date errors", () => {
  expect(birthDateProblem({ code: "23514", message: "member_too_young" })).toBe("member_too_young");
  expect(birthDateProblem({ code: "23514", message: "invalid_birth_date" })).toBe("invalid_birth_date");
  expect(birthDateProblem({ code: "23514", message: "other" })).toBeNull();
  expect(birthDateProblem({ code: "23505", message: "member_too_young" })).toBeNull();
  expect(birthDateProblem(null)).toBeNull();
});
