const setupTokenKey = "rakazo.firstAccountSetupToken";

export function readFirstAccountSetupToken(): string | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage.getItem(setupTokenKey);
  } catch (error) {
    if (!(error instanceof DOMException) || error.name !== "SecurityError") throw error;
    return null;
  }
}

export function storeFirstAccountSetupToken(token: string | null): void {
  try {
    if (token === null) window.sessionStorage.removeItem(setupTokenKey);
    else window.sessionStorage.setItem(setupTokenKey, token);
  } catch (error) {
    // The form keeps its in-memory token if the tab blocks storage or has no space.
    if (
      !(error instanceof DOMException) ||
      (error.name !== "SecurityError" && error.name !== "QuotaExceededError")
    ) {
      throw error;
    }
  }
}

type FirstAccountResult =
  | { status: "ok" }
  | { status: "conflict" }
  | { status: "forbidden" }
  | { status: "error"; httpStatus: number; problem: unknown };

export async function submitFirstAccount(
  email: string,
  password: string,
  token: string,
): Promise<FirstAccountResult> {
  const response = await fetch("/api/auth/first-account", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: email.trim(), password, token }),
  });
  if (response.status === 409) return { status: "conflict" };
  if (response.status === 403) return { status: "forbidden" };
  if (!response.ok) {
    const problem =
      response.status === 400 && response.headers.get("content-type")?.includes("application/json")
        ? await response.json()
        : null;
    return { status: "error", httpStatus: response.status, problem };
  }
  return { status: "ok" };
}
