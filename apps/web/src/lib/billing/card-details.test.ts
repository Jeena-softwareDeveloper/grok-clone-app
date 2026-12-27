import { expect, it } from "vitest";
import {
  cardDetails,
  cardNetwork,
  EMPTY_CARD_FORM,
  formatCardNumber,
  formatExpiry,
  invalidCardFields,
} from "./card-details";

const now = new Date(2026, 11, 27);
const valid = {
  number: "4111 1111 1111 1111",
  expiry: "12 / 26",
  cvv: "123",
  name: "Test Payer",
  contact: "+91 91234 56780",
};

it("names the network from the leading digits, RuPay before Discover-style 65", () => {
  expect(cardNetwork("4111")).toBe("visa");
  expect(cardNetwork("5104")).toBe("mastercard");
  expect(cardNetwork("2221")).toBe("mastercard");
  expect(cardNetwork("6521")).toBe("rupay");
  expect(cardNetwork("6070")).toBe("rupay");
  expect(cardNetwork("3782")).toBe("amex");
  expect(cardNetwork("9999")).toBeNull();
});

it("groups digits as printed on the card and stops at the network's length", () => {
  expect(formatCardNumber("4111111111111111")).toBe("4111 1111 1111 1111");
  expect(formatCardNumber("378282246310005999")).toBe("3782 822463 10005");
  expect(formatCardNumber("41a1-1")).toBe("4111");
});

it("adds the slash and the month's leading zero as the expiry is typed", () => {
  expect(formatExpiry("1")).toBe("1");
  expect(formatExpiry("4")).toBe("04");
  expect(formatExpiry("1228")).toBe("12 / 28");
});

it("flags each field a payment would fail on", () => {
  expect(invalidCardFields(valid, now)).toEqual([]);
  expect(invalidCardFields(EMPTY_CARD_FORM, now)).toEqual([
    "number",
    "expiry",
    "cvv",
    "name",
    "contact",
  ]);
  expect(invalidCardFields({ ...valid, number: "4111 1111 1111 1112" }, now)).toEqual(["number"]);
  expect(invalidCardFields({ ...valid, expiry: "11 / 26" }, now)).toEqual(["expiry"]);
  expect(invalidCardFields({ ...valid, expiry: "13 / 27" }, now)).toEqual(["expiry"]);
  expect(invalidCardFields({ ...valid, number: "3782 822463 10005" }, now)).toEqual(["cvv"]);
  expect(invalidCardFields({ ...valid, contact: "12345" }, now)).toEqual(["contact"]);
});

it("hands the provider bare digits and a split expiry", () => {
  expect(cardDetails(valid)).toEqual({
    number: "4111111111111111",
    expiryMonth: "12",
    expiryYear: "26",
    cvv: "123",
    name: "Test Payer",
    contact: "+919123456780",
  });
});
