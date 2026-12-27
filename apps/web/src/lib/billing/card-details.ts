export type CardNetwork = "visa" | "mastercard" | "rupay" | "amex" | "diners";

export const CARD_NETWORK_NAMES: Record<CardNetwork, string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  rupay: "RuPay",
  amex: "American Express",
  diners: "Diners Club",
};

// Checked in order: RuPay shares 65 with Discover and is the one issued in India.
const NETWORK_PREFIXES: [CardNetwork, RegExp][] = [
  ["amex", /^3[47]/],
  ["diners", /^3(?:0[0-5]|[689])/],
  ["rupay", /^(?:508|60|65|81|82)/],
  ["mastercard", /^(?:5[1-5]|222[1-9]|22[3-9]|2[3-6]|27[01]|2720)/],
  ["visa", /^4/],
];

/** What the card form holds, as typed. It never leaves the page except to the provider's script. */
export type CardForm = {
  number: string;
  expiry: string;
  cvv: string;
  name: string;
  contact: string;
};

export const EMPTY_CARD_FORM: CardForm = { number: "", expiry: "", cvv: "", name: "", contact: "" };

/** The card as the provider's script takes it. */
export type CardDetails = {
  number: string;
  expiryMonth: string;
  expiryYear: string;
  cvv: string;
  name: string;
  contact: string;
};

const digitsOf = (value: string) => value.replace(/\D/g, "");

export function cardNetwork(number: string): CardNetwork | null {
  const digits = digitsOf(number);
  return NETWORK_PREFIXES.find(([, prefix]) => prefix.test(digits))?.[0] ?? null;
}

function cardLength(network: CardNetwork | null): number {
  if (network === "amex") return 15;
  if (network === "diners") return 14;
  return 19;
}

/** Digits in the groups printed on the card: 4-6-5 for American Express, fours otherwise. */
export function formatCardNumber(value: string): string {
  const network = cardNetwork(value);
  const digits = digitsOf(value).slice(0, cardLength(network));
  const groups = network === "amex" || network === "diners" ? [4, 6, 5] : [4, 4, 4, 4, 3];
  const parts: string[] = [];
  let at = 0;
  for (const size of groups) {
    if (at >= digits.length) break;
    parts.push(digits.slice(at, at + size));
    at += size;
  }
  return parts.join(" ");
}

export function passesLuhn(number: string): boolean {
  const digits = digitsOf(number);
  let sum = 0;
  for (let index = 0; index < digits.length; index++) {
    let digit = Number(digits[digits.length - 1 - index]);
    if (index % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return digits.length > 0 && sum % 10 === 0;
}

/** `MM / YY`, adding the leading zero a single month digit above 1 implies. */
export function formatExpiry(value: string): string {
  let digits = digitsOf(value).slice(0, 4);
  if (/^[2-9]/.test(digits)) digits = `0${digits}`.slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)} / ${digits.slice(2)}` : digits;
}

export function cvvLength(number: string): number {
  return cardNetwork(number) === "amex" ? 4 : 3;
}

const normalizedContact = (value: string) => value.replace(/[\s()-]/g, "");

function expiryValid(expiry: string, now: Date): boolean {
  if (expiry.length !== 4) return false;
  const month = Number(expiry.slice(0, 2));
  const expires = (2000 + Number(expiry.slice(2))) * 12 + month;
  const thisMonth = now.getFullYear() * 12 + now.getMonth() + 1;
  return month >= 1 && month <= 12 && expires >= thisMonth && expires <= thisMonth + 20 * 12;
}

/** The fields that would not pass as a card, in form order. */
export function invalidCardFields(form: CardForm, now = new Date()): (keyof CardForm)[] {
  const number = digitsOf(form.number);
  const valid: Record<keyof CardForm, boolean> = {
    number:
      number.length >= 12 &&
      (cardNetwork(number) !== "amex" || number.length === 15) &&
      passesLuhn(number),
    expiry: expiryValid(digitsOf(form.expiry), now),
    cvv: digitsOf(form.cvv).length === cvvLength(number),
    name: form.name.trim().length > 0,
    contact: /^\+?\d{10,15}$/.test(normalizedContact(form.contact)),
  };
  return (Object.keys(valid) as (keyof CardForm)[]).filter((field) => !valid[field]);
}

export function cardDetails(form: CardForm): CardDetails {
  const expiry = digitsOf(form.expiry);
  return {
    number: digitsOf(form.number),
    expiryMonth: expiry.slice(0, 2),
    expiryYear: expiry.slice(2),
    cvv: digitsOf(form.cvv),
    name: form.name.trim(),
    contact: normalizedContact(form.contact),
  };
}
