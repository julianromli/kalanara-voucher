import { describe, expect, test } from "vitest";
import { validateCheckoutRequest } from "@/lib/payment/checkout-validation";

const base = {
  customerName: "Tri",
  customerEmail: "tri@gmail.com",
  customerPhone: "081234567890",
  serviceId: "service-1",
  recipientName: "Dias",
  recipientEmail: "dias@gmail.com",
  deliveryMethod: "EMAIL",
  sendTo: "RECIPIENT",
};

describe("checkout email validation", () => {
  test("accepts valid buyer and recipient emails", () => {
    expect(validateCheckoutRequest(base)).not.toBeNull();
  });

  test("rejects a buyer email without a domain ending", () => {
    expect(validateCheckoutRequest({ ...base, customerEmail: "tri@gmail" })).toBeNull();
  });

  test("rejects a recipient email without a domain ending", () => {
    expect(validateCheckoutRequest({ ...base, recipientEmail: "dias@gmail" })).toBeNull();
  });

  test("one bad recipient email in a cart rejects the whole checkout", () => {
    const item = {
      serviceId: "service-1",
      recipientName: "Dias",
      recipientEmail: "dias@gmail.com",
      deliveryMethod: "EMAIL",
      sendTo: "RECIPIENT",
    };
    const cart = {
      customerName: base.customerName,
      customerEmail: base.customerEmail,
      customerPhone: base.customerPhone,
      lineItems: [item, { ...item, recipientEmail: "rani@yahoo" }],
    };
    expect(validateCheckoutRequest(cart)).toBeNull();
    expect(
      validateCheckoutRequest({ ...cart, lineItems: [item, { ...item, recipientEmail: "rani@yahoo.com" }] })?.lineItems
    ).toHaveLength(2);
  });
});

describe("checkout limits shared with the database", () => {
  const item = {
    serviceId: "service-1",
    recipientName: "Dias",
    recipientEmail: "dias@gmail.com",
    deliveryMethod: "EMAIL",
    sendTo: "RECIPIENT",
  };
  const cart = (lineItems: unknown[]) => ({
    customerName: base.customerName,
    customerEmail: base.customerEmail,
    customerPhone: base.customerPhone,
    lineItems,
  });

  test("accepts Indonesian and foreign phones and rejects malformed ones", () => {
    expect(validateCheckoutRequest(base)?.customerPhone).toBe("6281234567890");
    expect(validateCheckoutRequest({ ...base, customerPhone: "+65 8123 4567" })?.customerPhone).toBe("6581234567");
    expect(validateCheckoutRequest({ ...base, customerPhone: "0812" })).toBeNull();
    expect(validateCheckoutRequest({ ...base, customerPhone: "abc" })).toBeNull();
  });

  test("limits names to 120 characters and messages to 1000", () => {
    expect(validateCheckoutRequest({ ...base, customerName: "a".repeat(120) })).not.toBeNull();
    expect(validateCheckoutRequest({ ...base, customerName: "a".repeat(121) })).toBeNull();
    expect(validateCheckoutRequest({ ...base, recipientName: "a".repeat(121) })).toBeNull();
    expect(validateCheckoutRequest({ ...base, senderMessage: "😀".repeat(1000) })).not.toBeNull();
    expect(validateCheckoutRequest({ ...base, senderMessage: "a".repeat(1001) })).toBeNull();
  });

  test("one overlong item rejects the whole cart", () => {
    expect(validateCheckoutRequest(cart([item, { ...item, recipientName: "a".repeat(121) }]))).toBeNull();
    expect(validateCheckoutRequest(cart([item, { ...item, senderMessage: "a".repeat(1001) }]))).toBeNull();
  });

  test("accepts at most 50 items", () => {
    expect(validateCheckoutRequest(cart(Array(50).fill(item)))?.lineItems).toHaveLength(50);
    expect(validateCheckoutRequest(cart(Array(51).fill(item)))).toBeNull();
  });

  test("drops an invalid optional recipient phone and rejects an invalid required one", () => {
    const optional = validateCheckoutRequest({ ...base, recipientPhone: "123" });
    expect(optional).not.toBeNull();
    expect(optional?.lineItems[0].recipientPhone).toBeUndefined();
    expect(
      validateCheckoutRequest({ ...base, sendTo: "PURCHASER", deliveryMethod: "BOTH", recipientPhone: "123" })
        ?.lineItems[0].recipientPhone
    ).toBeUndefined();
    expect(validateCheckoutRequest({ ...base, deliveryMethod: "BOTH", recipientPhone: "123" })).toBeNull();
    expect(
      validateCheckoutRequest({ ...base, deliveryMethod: "BOTH", recipientPhone: "081298765432" })
        ?.lineItems[0].recipientPhone
    ).toBe("6281298765432");
  });
});
