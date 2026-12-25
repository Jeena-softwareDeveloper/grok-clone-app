import { SIGNUP_SURFACE_HEADER } from "@rakazo/contracts";
import { expect, it } from "vitest";
import { signupAdmitter } from "./signup-admission.js";

const from = (surface: string) => new Headers({ [SIGNUP_SURFACE_HEADER]: surface });

it("leaves signup as it was when nothing is billed", () => {
  expect(signupAdmitter({ billed: false })).toBeUndefined();
  const base = () => false;
  expect(signupAdmitter({ billed: false, base })).toBe(base);
});

it("closes signup to the mobile apps when plans are sold, and keeps it open elsewhere", () => {
  const admits = signupAdmitter({ billed: true })!;
  expect(admits(from("ios"))).toBe(false);
  expect(admits(from("android"))).toBe(false);
  expect(admits(from("web"))).toBe(true);
  expect(admits(undefined)).toBe(true);
});

it("still requires the base admitter on the surfaces that stay open", () => {
  const admits = signupAdmitter({
    billed: true,
    base: (headers) => headers?.has("x-ok") ?? false,
  })!;
  expect(admits(new Headers({ "x-ok": "1" }))).toBe(true);
  expect(admits(from("web"))).toBe(false);
});
