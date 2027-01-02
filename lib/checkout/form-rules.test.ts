import { describe, expect, test } from "vitest";
import {
  customerNameRules,
  customerPhoneRules,
  recipientNameRules,
  recipientPhoneRules,
  senderMessageRules,
} from "@/lib/checkout/form-rules";
import { SendTo } from "@/lib/types";

const checkPhone = (value: string) => customerPhoneRules.validate(customerPhoneRules.setValueAs(value));

describe("checkout form rules", () => {
  test.each(["0812-3456-7890", "+62 812 3456 7890", "(0812) 3456 7890", "+65 8123 4567"])(
    "accepts phone %s",
    (value) => expect(checkPhone(value)).toBe(true)
  );

  test.each(["0812", "08123456789012345", "abc081234567890", "1234567", "1234567890"])("rejects phone %s", (value) =>
    expect(checkPhone(value)).toBe("Gunakan format 08xxxxxxxx atau +62xxxxxxxx")
  );

  test("does not check an optional recipient phone", () => {
    expect(recipientPhoneRules(false).validate("123")).toBe(true);
  });

  test("limits names to 120 characters", () => {
    expect(customerNameRules.validate("a".repeat(120))).toBe(true);
    expect(customerNameRules.validate("a".repeat(121))).toBe("Nama maksimal 120 karakter");
    for (const sendTo of [SendTo.PURCHASER, SendTo.RECIPIENT]) {
      expect(recipientNameRules(sendTo).validate("a".repeat(121))).toBe("Nama maksimal 120 karakter");
    }
    expect(recipientNameRules(SendTo.RECIPIENT).validate(" ")).toBe("Nama penerima wajib diisi");
  });

  test("limits the message to 1000 characters", () => {
    expect(senderMessageRules.validate(` ${"a".repeat(1000)} `)).toBe(true);
    expect(senderMessageRules.validate("a".repeat(1001))).toBe("Pesan maksimal 1000 karakter");
  });
});
