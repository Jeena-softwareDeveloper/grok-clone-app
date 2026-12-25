import { t } from "@lingui/core/macro";
import { SIGNUP_SURFACE_HEADER } from "@rakazo/contracts";
import { readBoundedJsonResponse } from "@rakazo/core";
import { authErrorText } from "../query/user-error";

export const APP_LINK_PATH = "/app-link";
export const APP_LINK_CONTINUE_PATH = "/app-link/continue";

/** Where the paywall returns once a plan is paid, so the mobile hand-off can finish. */
const RETURN_KEY = "rakazo:after-payment";

export function rememberPaymentReturn(path: string | null) {
  try {
    if (path) sessionStorage.setItem(RETURN_KEY, path);
    else sessionStorage.removeItem(RETURN_KEY);
  } catch {
    // Storage can be blocked; the paywall then returns to the app.
  }
}

export function paymentReturnPath(): string {
  try {
    const path = sessionStorage.getItem(RETURN_KEY);
    return path?.startsWith(`${APP_LINK_CONTINUE_PATH}?`) ? path : "/app";
  } catch {
    return "/app";
  }
}

async function post<T>(path: string, body: unknown, fallback: string): Promise<T> {
  const response = await fetch(`/api/auth/mobile-email-link/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", [SIGNUP_SURFACE_HEADER]: "web" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  let parsed: unknown;
  try {
    parsed = await readBoundedJsonResponse<unknown>(response, 64 * 1024);
  } catch {
    // Gateways may return HTML or an empty body.
  }
  if (!response.ok) throw new Error(authErrorText(parsed, fallback));
  return parsed as T;
}

/** Signs in, or creates the account, for the address the link was sent to. */
export async function acceptAppLink(token: string): Promise<void> {
  await post("accept", { token }, t`This link is invalid or expired`);
}

/** A one-time code the phone app trades for its own session. */
export async function appHandoffCode(token: string): Promise<string> {
  const result = await post<{ code: string }>("handoff", { token }, t`Could not open the app`);
  return result.code;
}

export function appSignInUrl(code: string): string {
  return `jeenora://sign-in?code=${encodeURIComponent(code)}`;
}
