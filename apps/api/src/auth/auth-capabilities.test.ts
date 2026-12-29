import type { Auth } from "@rakazo/auth";
import type { Db } from "@rakazo/db";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { AppEnv } from "../env.js";
import { mountAuthCapabilities } from "./auth-capabilities.js";

let testAddress = 0;

function testApp(options: {
  emailCodeSignIn: boolean;
  adminEmails?: string[];
  passwordAuth?: boolean;
}) {
  const app = new Hono();
  const ip = `203.0.113.${++testAddress}`;
  mountAuthCapabilities(app, {
    env: {
      passwordAuth: options.passwordAuth ?? true,
      webOrigin: "https://desk.example.test",
      adminEmails: options.adminEmails ?? [],
      social: undefined,
      oidc: undefined,
      firstAccountSetup: false,
      desktopStackToken: undefined,
      passkeyAppleAppIds: [],
      passkeyAndroidCertFingerprints: [],
    } as unknown as AppEnv,
    auth: {
      emailCodeSignIn: options.emailCodeSignIn,
      passkeyRpId: null,
      registrationOpen: () => true,
      ssoAvailability: () => undefined,
    } as unknown as Auth,
    email: undefined,
    billing: undefined,
    prisma: {} as Db,
    clientIp: () => ip,
  });
  return app;
}

async function methodFor(app: Hono, email: string) {
  const res = await app.request("/api/auth/sign-in-method", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email }),
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { method: string }).method;
}

describe("POST /api/auth/sign-in-method", () => {
  it("routes configured admin emails to password and all other emails to otp", async () => {
    const app = testApp({
      emailCodeSignIn: true,
      adminEmails: ["admin@example.test"],
    });

    expect(await methodFor(app, "admin@example.test")).toBe("password");
    expect(await methodFor(app, " ADMIN@EXAMPLE.TEST ")).toBe("password");
    expect(await methodFor(app, "customer@example.test")).toBe("otp");
  });

  it("falls back to password for everyone when email code sign-in is disabled", async () => {
    const app = testApp({
      emailCodeSignIn: false,
      adminEmails: ["admin@example.test"],
    });

    expect(await methodFor(app, "customer@example.test")).toBe("password");
  });

  it("rate-limits repeated lookups from the same address", async () => {
    const app = testApp({
      emailCodeSignIn: true,
      adminEmails: ["admin@example.test"],
    });
    for (let i = 0; i < 30; i++) {
      expect(await methodFor(app, "customer@example.test")).toBe("otp");
    }
    const blocked = await app.request("/api/auth/sign-in-method", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "customer@example.test" }),
    });
    expect(blocked.status).toBe(429);
  });
});
