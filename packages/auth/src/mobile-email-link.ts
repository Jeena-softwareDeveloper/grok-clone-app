import { randomBytes } from "node:crypto";
import { bestEffort } from "@rakazo/logging/best-effort";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint, sessionMiddleware } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { CODE_EXPIRES_MS, challengeOf, consumeSignInCode } from "./sign-in-code.js";

/** Stored hashed (see `verification.storeIdentifier`), so the table never holds a usable link. */
export const MOBILE_LINK_TOKEN_PREFIX = "mobile-link-token-";
export const MOBILE_LINK_CODE_PREFIX = "mobile-link-code-";

/** Long enough to pay for a plan on the website before handing back to the app. */
const LINK_EXPIRES_MS = 60 * 60_000;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+$/;

interface LinkPayload {
  email: string;
  challenge: string;
}

interface MobileEmailLinkOptions {
  webOrigin: string;
  /** Sends the sign-in link. Not awaited, so a refused address answers as fast as any other. */
  sendLink: (email: string, url: string, headers: Headers | undefined) => Promise<void>;
  /** Whether the server registers this address at all, asked when the app requests a link. */
  mayRegister: (email: string) => boolean;
  /** Whether this request, made on the website, may create an account for an address with none. */
  admitsNewAccount: (email: string, headers: Headers | undefined) => boolean;
  /** Drops what an unverified account held under an address its owner has now proven. */
  onEmailProven: (userId: string) => Promise<void>;
  /** The plan check before an app is handed a session. Omitted when nothing is billed. */
  hasPlanAccess?: (userId: string) => Promise<boolean>;
}

const invalidLink = () =>
  new APIError("BAD_REQUEST", {
    message: "This sign-in link has expired. Request a new one in the app.",
    code: "INVALID_SIGN_IN_LINK",
  });

async function readLink(
  ctx: { context: { internalAdapter: { findVerificationValue(id: string): Promise<unknown> } } },
  token: unknown,
): Promise<LinkPayload> {
  if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) throw invalidLink();
  const stored = (await ctx.context.internalAdapter.findVerificationValue(
    MOBILE_LINK_TOKEN_PREFIX + token,
  )) as { value: string; expiresAt: Date } | null;
  if (!stored || stored.expiresAt.getTime() <= Date.now()) throw invalidLink();
  try {
    const payload = JSON.parse(stored.value) as Partial<LinkPayload>;
    if (typeof payload.email === "string" && typeof payload.challenge === "string")
      return { email: payload.email, challenge: payload.challenge };
  } catch {
    // Falls through to the same refusal as an unknown link.
  }
  throw invalidLink();
}

/**
 * Email-link sign-in for the mobile apps. The app asks for a link, the person finishes on the
 * website (signing in or creating the account, and paying a plan), and the website hands back a
 * one-time code that only the asking app can exchange, because only it was given the verifier.
 */
export function mobileEmailLink(options: MobileEmailLinkOptions): BetterAuthPlugin {
  return {
    id: "mobile-email-link",
    endpoints: {
      startMobileEmailLink: createAuthEndpoint(
        "/mobile-email-link/start",
        { method: "POST" },
        async (ctx) => {
          ctx.setHeader("cache-control", "no-store");
          const { email: rawEmail } = (ctx.body ?? {}) as { email?: unknown };
          const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
          if (!EMAIL_PATTERN.test(email) || email.length > 254)
            throw new APIError("BAD_REQUEST", { code: "INVALID_EMAIL", message: "Invalid email" });
          // Only the asking app is given the verifier; the email carries the link alone.
          const verifier = randomBytes(32).toString("base64url");
          const challenge = challengeOf(verifier);
          // An address that cannot sign in or register gets no email, and the same answer.
          const known = await ctx.context.internalAdapter.findUserByEmail(email);
          if (known || options.mayRegister(email)) {
            const token = randomBytes(32).toString("base64url");
            await ctx.context.internalAdapter.createVerificationValue({
              identifier: MOBILE_LINK_TOKEN_PREFIX + token,
              value: JSON.stringify({ email, challenge } satisfies LinkPayload),
              expiresAt: new Date(Date.now() + LINK_EXPIRES_MS),
            });
            const url = new URL("/app-link", options.webOrigin);
            url.searchParams.set("token", token);
            void bestEffort(
              "send the mobile sign-in link",
              options.sendLink(email, url.href, ctx.headers),
            );
          }
          return ctx.json({ success: true, verifier });
        },
      ),
      acceptMobileEmailLink: createAuthEndpoint(
        "/mobile-email-link/accept",
        { method: "POST" },
        async (ctx) => {
          ctx.setHeader("cache-control", "no-store");
          const { email } = await readLink(ctx, (ctx.body as { token?: unknown } | null)?.token);
          let user = (await ctx.context.internalAdapter.findUserByEmail(email))?.user;
          if (!user) {
            if (!options.admitsNewAccount(email, ctx.headers)) {
              throw new APIError("BAD_REQUEST", {
                code: "REGISTRATION_CLOSED",
                message: "Registration is closed",
              });
            }
            user = await ctx.context.internalAdapter.createUser(
              { email, name: email.split("@")[0] || "User", emailVerified: true },
              { method: "mobile-email-link" },
            );
          } else if (!user.emailVerified) {
            await options.onEmailProven(user.id);
            user = await ctx.context.internalAdapter.updateUser(user.id, { emailVerified: true });
          }
          const session = await ctx.context.internalAdapter.createSession(user.id);
          await setSessionCookie(ctx, { session, user });
          return ctx.json({ user: { id: user.id, email: user.email, name: user.name } });
        },
      ),
      handoffMobileEmailLink: createAuthEndpoint(
        "/mobile-email-link/handoff",
        { method: "POST", use: [sessionMiddleware] },
        async (ctx) => {
          ctx.setHeader("cache-control", "no-store");
          const { user } = ctx.context.session;
          const link = await readLink(ctx, (ctx.body as { token?: unknown } | null)?.token);
          if (user.email.toLowerCase() !== link.email) throw invalidLink();
          if (options.hasPlanAccess && !(await options.hasPlanAccess(user.id))) {
            throw new APIError("PAYMENT_REQUIRED", {
              code: "NO_ACTIVE_PLAN",
              message: "This account has no active plan.",
            });
          }
          const code = randomBytes(32).toString("base64url");
          await ctx.context.internalAdapter.createVerificationValue({
            identifier: MOBILE_LINK_CODE_PREFIX + code,
            value: JSON.stringify({ challenge: link.challenge, userId: user.id }),
            expiresAt: new Date(Date.now() + CODE_EXPIRES_MS),
          });
          return ctx.json({ code });
        },
      ),
      exchangeMobileEmailLink: createAuthEndpoint(
        "/mobile-email-link/exchange",
        { method: "POST" },
        async (ctx) => {
          ctx.setHeader("cache-control", "no-store");
          const userId = await consumeSignInCode(ctx, MOBILE_LINK_CODE_PREFIX, "userId");
          const user = await ctx.context.internalAdapter.findUserById(userId);
          if (!user) throw invalidLink();
          const session = await ctx.context.internalAdapter.createSession(user.id);
          await setSessionCookie(ctx, { session, user });
          return ctx.json({ user: { id: user.id, email: user.email, name: user.name } });
        },
      ),
    },
  };
}
