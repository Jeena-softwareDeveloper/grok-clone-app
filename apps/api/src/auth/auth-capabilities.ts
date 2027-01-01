import type { TransactionalEmailProvider } from "@rakazo/adapter-kit";
import type { Auth } from "@rakazo/auth";
import { MOBILE_PASSKEY_SIGN_IN_PATH, publicSignInProviders } from "@rakazo/auth";
import type { AuthCapabilities } from "@rakazo/contracts";
import type { Db } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import type { Context, Hono } from "hono";
import type { BillingService } from "../billing/billing.js";
import { isBillingConfigured } from "../billing/billing.js";
import type { AppEnv } from "../env.js";
import { nativePasskeys } from "../http/app-association.js";
import { throttleKey, windowCounter } from "../http/window-counter.js";
import { mountFirstAccount } from "./first-account.js";
import { cacheFirstAccountAvailability, firstAccountAvailable } from "./first-account-link.js";

const SIGN_IN_METHOD_WINDOW_MS = 60_000;
const SIGN_IN_METHOD_PER_WINDOW = 30;
const signInMethodRequests = windowCounter(SIGN_IN_METHOD_WINDOW_MS);

/** `GET /api/auth/capabilities`: the sign-in options this deployment offers. */
export function mountAuthCapabilities(
  app: Hono,
  {
    env,
    auth,
    email,
    billing,
    prisma,
    clientIp,
  }: {
    env: AppEnv;
    auth: Auth;
    email: TransactionalEmailProvider | undefined;
    billing: BillingService | undefined;
    prisma: Db;
    clientIp?: (c: Context) => string | undefined;
  },
) {
  const setupAvailability = cacheFirstAccountAvailability(() => firstAccountAvailable(prisma));
  app.get("/api/auth/capabilities", async (c) => {
    const registrationOpen = !env.firstAccountSetup && auth.registrationOpen(c.req.raw.headers);
    return c.json({
      sso: env.oidc
        ? { name: env.oidc.name, availability: auth.ssoAvailability() ?? "checking" }
        : null,
      providers: publicSignInProviders(env.social, env.oidc),
      passwordAuth: env.passwordAuth !== false,
      passwordReset: env.passwordAuth !== false && Boolean(email),
      resetUrl:
        env.passwordAuth !== false && email ? new URL("/reset-password", env.webOrigin).href : null,
      emailCode: auth.emailCodeSignIn,
      // Desktop admission can vary by request. Other deployments only need to signal closure.
      registrationOpen: env.desktopStackToken || !registrationOpen ? registrationOpen : undefined,
      firstAccountSetup: env.firstAccountSetup ? await setupAvailability.read() : undefined,
      billing: isBillingConfigured(billing),
      passkeyRpId: auth.passkeyRpId,
      nativePasskeys: nativePasskeys(env, auth.passkeyRpId),
      passkeySignInUrl: auth.passkeyRpId
        ? new URL(MOBILE_PASSKEY_SIGN_IN_PATH, env.webOrigin).href
        : null,
      crispWebsiteId: isBillingConfigured(billing) ? (env.crispWebsiteId ?? null) : null,
      demoAccount: env.demoAccount ?? null,
    } satisfies AuthCapabilities);
  });
  app.post("/api/auth/sign-in-method", async (c) => {
    if (signInMethodRequests(throttleKey(clientIp?.(c))) > SIGN_IN_METHOD_PER_WINDOW) {
      return c.json({ error: "Too many sign-in attempts. Try again later." }, 429, {
        "retry-after": String(SIGN_IN_METHOD_WINDOW_MS / 1000),
      });
    }
    const body = await bestEffort("read the sign-in method request", c.req.json());
    const rawEmail =
      body && typeof body === "object" && "email" in body && typeof body.email === "string"
        ? body.email.trim().toLowerCase()
        : "";
    const admins = env.adminEmails ?? [];
    const isAdminEmail = rawEmail.length > 0 && admins.includes(rawEmail);
    if (env.passwordAuth !== false && (!auth.emailCodeSignIn || isAdminEmail)) {
      return c.json({ method: "password" as const });
    }
    return c.json({ method: "otp" as const });
  });
  mountFirstAccount(app, { env, auth, prisma, onSetupClosed: setupAvailability.close });
}
