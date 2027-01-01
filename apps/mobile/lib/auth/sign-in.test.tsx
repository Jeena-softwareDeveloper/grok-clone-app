// @vitest-environment jsdom
import { deferred } from "@rakazo/core/test-async";
import { tokensForAppearance } from "@rakazo/ui-tokens";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import SignIn from "../../app/sign-in";
import { rpc } from "../api/api";
import type * as Endpoint from "../api/endpoint";
import { settledSessionToken } from "../api/session";
import type { NativeActionButtonProps } from "../native/native-controls";
import { confirmUnsentSendLoss } from "../thread/send/unsent-send-warning";
import {
  finishEmailLink,
  passwordResetCapabilities,
  sendEmailCode,
  signIn,
  signInWithEmailCode,
  signUp,
} from "./api-auth";
import { continueWithSso } from "./sso";

const route = vi.hoisted(() => ({
  mode: "in",
  code: undefined as string | undefined,
  waiting: false,
  redirect: vi.fn(),
}));
const router = vi.hoisted(() => ({ replace: vi.fn(), setParams: vi.fn() }));
const server = vi.hoisted(() => ({ base: "https://example.invalid", refocus: () => {} }));

vi.mock("expo-router", () => ({
  Redirect: ({ href }: { href: string }) => {
    route.redirect(href);
    return null;
  },
  useRouter: () => router,
  useLocalSearchParams: () => route,
  useFocusEffect: (effect: () => void) => {
    server.refocus = effect;
  },
}));
vi.mock("react-native", () => {
  const Container = ({ children }: { children: ReactNode }) => <div>{children}</div>;
  return {
    Platform: { OS: "ios" },
    StyleSheet: { create: <T extends Record<string, unknown>>(styles: T): T => styles },
    Linking: { openURL: vi.fn(async () => undefined) },
    Keyboard: {
      dismiss: vi.fn(),
      addListener: () => ({ remove: vi.fn() }),
    },
    AccessibilityInfo: { announceForAccessibility: vi.fn() },
    TouchableWithoutFeedback: Container,
    ActivityIndicator: ({ accessibilityLabel }: { accessibilityLabel?: string }) => (
      <div role="progressbar" aria-label={accessibilityLabel} />
    ),
    View: Container,
    ScrollView: Container,
    Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
    TextInput: ({
      accessibilityLabel,
      placeholder,
      secureTextEntry,
      textContentType,
      autoComplete,
      keyboardType,
      maxLength,
      value,
      onChangeText,
      onSubmitEditing,
    }: {
      accessibilityLabel?: string;
      placeholder: string;
      secureTextEntry?: boolean;
      textContentType?: string;
      autoComplete?: string;
      keyboardType?: string;
      maxLength?: number;
      value?: string;
      onChangeText?: (value: string) => void;
      onSubmitEditing?: () => void;
    }) => (
      <input
        aria-label={accessibilityLabel ?? placeholder}
        type={secureTextEntry ? "password" : "text"}
        data-text-content-type={textContentType}
        autoComplete={autoComplete}
        inputMode={keyboardType === "number-pad" ? "numeric" : undefined}
        maxLength={maxLength}
        value={value}
        onChange={(event) => onChangeText?.(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") onSubmitEditing?.();
        }}
      />
    ),
    Pressable: ({
      children,
      onPress,
      accessibilityLabel,
      disabled,
    }: {
      children: ReactNode;
      onPress: () => void;
      accessibilityLabel?: string;
      disabled?: boolean;
    }) => (
      <button type="button" aria-label={accessibilityLabel} disabled={disabled} onClick={onPress}>
        {children}
      </button>
    ),
    useWindowDimensions: () => ({ width: 390, height: 844, scale: 1, fontScale: 1 }),
  };
});
vi.mock("react-native-keyboard-controller", () => ({
  KeyboardAwareScrollView: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  KeyboardStickyView: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  AndroidSoftInputModes: { SOFT_INPUT_ADJUST_NOTHING: 48 },
  KeyboardController: { setInputMode: () => undefined, setDefaultMode: () => undefined },
}));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../components/ui/app-mark", () => ({
  AppMark: () => null,
}));
vi.mock("../../components/native/native-action-button", () => ({
  NativeActionButton: ({
    label,
    accessibilityLabel,
    prominence = "primary",
    onPress,
    disabled,
  }: NativeActionButtonProps) => (
    <button
      type="button"
      aria-label={accessibilityLabel}
      data-prominence={prominence}
      disabled={disabled}
      onClick={onPress}
    >
      {label}
    </button>
  ),
}));
vi.mock("../native/native", () => ({
  useMobileTokens: () => tokensForAppearance("light"),
  useResolvedAppearance: () => "light",
}));
vi.mock("expo-apple-authentication", () => ({
  isAvailableAsync: vi.fn(async () => true),
  AppleAuthenticationButton: ({
    onPress,
    accessibilityLabel,
  }: {
    onPress: () => void;
    accessibilityLabel?: string;
  }) => (
    <button type="button" data-native-provider="true" onClick={onPress}>
      {accessibilityLabel ?? "Continue with Apple"}
    </button>
  ),
  AppleAuthenticationButtonType: { CONTINUE: 1, SIGN_IN: 0, SIGN_UP: 2 },
  AppleAuthenticationButtonStyle: { WHITE: 0, WHITE_OUTLINE: 1, BLACK: 2 },
}));
vi.mock("react-native-reanimated", () => ({
  default: { View: ({ children }: { children?: ReactNode }) => <div>{children}</div> },
  Easing: { ease: "ease", linear: "linear", inOut: (easing: unknown) => easing },
  useAnimatedStyle: (style: () => unknown) => style(),
  useReducedMotion: () => true,
  useSharedValue: (value: unknown) => ({ value }),
  withDelay: (_delay: number, value: unknown) => value,
  withRepeat: (value: unknown) => value,
  withSequence: (...values: unknown[]) => values[0],
  withTiming: (value: unknown) => value,
}));
vi.mock("react-native-svg", () => ({
  default: () => null,
  Circle: () => null,
  Defs: () => null,
  Ellipse: () => null,
  LinearGradient: () => null,
  Path: () => null,
  RadialGradient: () => null,
  Stop: () => null,
}));
vi.mock("../api/api", () => ({
  currentApiBase: () => server.base,
  selectedSpaceId: () => null,
  captureApiRequestContext: async () => ({
    apiBase: server.base,
    sessionGeneration: 1,
    headers: {},
  }),
  rpc: vi.fn(),
}));
vi.mock("../api/endpoint", async (importOriginal) => ({
  ...(await importOriginal<typeof Endpoint>()),
  displayApiHost: () => "example.invalid",
  usesCustomApiBase: (base: string) => base !== "https://example.invalid",
}));
vi.mock("../api/session", () => ({
  currentSessionGeneration: () => 1,
  settledSessionToken: vi.fn().mockResolvedValue(null),
}));
vi.mock("./api-auth", () => ({
  passwordResetCapabilities: vi.fn(),
  requestPasswordReset: vi.fn(),
  finishEmailLink: vi.fn(),
  sendEmailCode: vi.fn(),
  signInWithEmailCode: vi.fn(),
  signIn: vi.fn(),
  signUp: vi.fn(),
}));
vi.mock("../api/api-server", () => ({ switchAccount: vi.fn() }));
vi.mock("../api/server-headers", () => ({ serverHeaders: () => ({}) }));
const noParkedAccounts: never[] = [];
vi.mock("../api/server-sessions", () => ({
  parkedAccounts: () => noParkedAccounts,
  subscribeParkedAccounts: () => () => undefined,
}));
vi.mock("../composer/incoming-share", () => ({ hasIncomingShare: () => route.waiting }));
vi.mock("./sso", () => ({ continueWithSso: vi.fn() }));
vi.mock("../thread/send/unsent-send-warning", () => ({ confirmUnsentSendLoss: vi.fn() }));
vi.mock("../api/user-error", () => ({ credentialIssueText: vi.fn(), errorText: vi.fn() }));

const capabilities = {
  passwordAuth: true,
  passwordReset: true,
  resetUrl: "https://example.invalid/reset-password",
  sso: null,
};
const exampleSso = { name: "Example", availability: "available" as const };
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  route.mode = "in";
  route.code = undefined;
  route.waiting = false;
  server.base = "https://example.invalid";
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(passwordResetCapabilities).mockResolvedValue(capabilities);
  // No waiting messages: every ordinary sign-in goes through without a prompt.
  vi.mocked(confirmUnsentSendLoss).mockResolvedValue(true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
async function render() {
  await act(async () => root.render(<SignIn />));
}
async function renderEmail() {
  await render();
  if (button("Continue with email")) await press("Continue with email");
}
function labelOf(node: Element) {
  return node.textContent?.replace(/\s+/g, " ").trim() || node.getAttribute("aria-label") || "";
}
function ssoButtons() {
  return [...host.querySelectorAll("button")].filter(
    (button) => labelOf(button) === "Continue with Example",
  );
}
function button(label: string) {
  return [...host.querySelectorAll("button")].find((button) => labelOf(button) === label);
}
function input(label: string) {
  return host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
}
async function type(field: HTMLInputElement, value: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setValue.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function press(label: string) {
  await act(async () => button(label)!.click());
}

it.each(["in", "up"])("offers a provider before the email form in %s mode", async (mode) => {
  route.mode = mode;
  vi.mocked(passwordResetCapabilities).mockResolvedValue({ ...capabilities, sso: exampleSso });
  await render();
  expect(input("Email")).toBeNull();
  expect(button("Continue with Example")).toBeDefined();
  expect(button("Continue with email")).toBeDefined();
  expect(host.textContent).toContain("Your AI Desk, Always On");
  expect(host.textContent).toContain("Secured by Jeenora Desk");
  expect(host.textContent).not.toContain("account?");
  await press("Continue with email");
  expect(input("Email")).not.toBeNull();
  expect(input("Name")).toBeNull();
  // Switching between signing in and creating an account stays on the email form.
  await press(mode === "in" ? "Sign up" : "Sign in");
  expect(input("Email")).not.toBeNull();
  expect(input("Name")).toBeNull();
  expect(button("Back")).toBeDefined();
  await press("Back");
  expect(input("Email")).toBeNull();
});

it.each(["in", "up"])(
  "shows one primary SSO action without credentials in SSO-only %s mode",
  async (mode) => {
    route.mode = mode;
    vi.mocked(passwordResetCapabilities).mockResolvedValue({
      ...capabilities,
      passwordAuth: false,
      sso: exampleSso,
    });
    await render();
    expect(ssoButtons()).toHaveLength(1);
    expect(ssoButtons()[0]!.disabled).toBe(false);
    expect(host.querySelector('button[data-prominence="quiet"]')).toBeNull();
    expect(host.querySelector("input")).toBeNull();
  },
);

it("offers native provider controls and uses browser OAuth for sign-in", async () => {
  vi.mocked(passwordResetCapabilities).mockResolvedValue({
    ...capabilities,
    sso: null,
    providers: [
      { id: "oidc", name: "Company" },
      { id: "google", name: "Google" },
      { id: "apple", name: "Apple" },
    ],
  });
  vi.mocked(continueWithSso).mockResolvedValue(false);
  await render();
  expect(input("Email")).toBeNull();
  expect(button("Continue with Google")).toBeDefined();
  expect(button("Continue with Apple")).toBeDefined();
  expect(host.querySelector("[data-native-provider]")).not.toBeNull();
  expect(button("Continue with email")).toBeDefined();
  expect(
    button("Continue with email")!.compareDocumentPosition(button("Continue with Company")!) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  await press("Continue with Company");
  expect(continueWithSso).toHaveBeenCalledWith("sign-in", "oidc");
  await press("Continue with Google");
  expect(continueWithSso).toHaveBeenCalledWith("sign-in", "google");
  await press("Continue with Apple");
  expect(continueWithSso).toHaveBeenCalledWith("sign-in", "apple");
  await press("Continue with email");
  expect(input("Email")).not.toBeNull();
});

it("shows the landing hub and email button without SSO when the server configures none", async () => {
  vi.mocked(passwordResetCapabilities).mockResolvedValue({ ...capabilities, sso: null });
  await render();
  expect(host.textContent).not.toContain("Continue with Example");
  expect(host.textContent).toContain("JEENORA DESK");
  expect(button("Continue with email")).toBeDefined();
  expect(input("Email")).toBeNull();
  await press("Continue with email");
  expect(input("Email")).not.toBeNull();
});

it("hides SSO and computer pairing during password recovery", async () => {
  await renderEmail();
  expect(button("Pair with computer")).toBeUndefined();
  const forgot = [...host.querySelectorAll("button")].find(
    (button) => button.textContent === "Forgot password?",
  )!;
  act(() => forgot.click());
  expect(button("Pair with computer")).toBeUndefined();
  expect(ssoButtons()).toHaveLength(0);
  expect(host.querySelector('input[type="password"]')).toBeNull();
  expect(host.querySelector('button[data-prominence="primary"]')?.textContent).toBe(
    "Send reset link",
  );
});

it("drops the check-your-email step when the server changes", async () => {
  vi.mocked(passwordResetCapabilities).mockResolvedValue({ ...capabilities, emailCode: true });
  vi.mocked(sendEmailCode).mockResolvedValue();
  await renderEmail();
  await type(input("Email")!, "ada@example.test");
  await press("Send Verification Code");
  expect(button("Pair with computer")).toBeUndefined();
  expect(host.textContent).toContain("Enter 6-Digit Code");

  server.base = "https://other.invalid";
  await act(async () => server.refocus());
  expect(button("Pair with computer")).toBeUndefined();
  expect(host.textContent).not.toContain("Enter 6-Digit Code");
  expect(button("Send Verification Code")).toBeDefined();
});

it("asks only for the email when the server signs in by email, even with other providers", async () => {
  vi.mocked(passwordResetCapabilities).mockResolvedValue({
    ...capabilities,
    emailCode: true,
    sso: exampleSso,
    providers: [{ id: "google", name: "Google" }],
  });
  await render();
  expect(host.textContent).toContain("Your AI Desk, Always On");
  expect(input("Email")).not.toBeNull();
  expect(button("Send Verification Code")).toBeDefined();
  expect(button("Continue with email")).toBeUndefined();
  expect(button("Continue with Google")).toBeUndefined();
  expect(button("Continue with Example")).toBeUndefined();
  expect(button("Use Google instead")).toBeUndefined();
  expect(button("Back")).toBeUndefined();
});

it("ignores a link sent by the previous server", async () => {
  vi.mocked(passwordResetCapabilities).mockResolvedValue({ ...capabilities, emailCode: true });
  vi.mocked(sendEmailCode).mockImplementation(async () => {
    server.base = "https://other.invalid";
  });
  await renderEmail();
  await type(input("Email")!, "ada@example.test");
  await press("Send Verification Code");
  expect(host.textContent).not.toContain("Enter 6-Digit Code");
});

it.each(["in", "up"])("asks for an emailed code by default in %s mode", async (mode) => {
  route.mode = mode;
  vi.mocked(passwordResetCapabilities).mockResolvedValue({ ...capabilities, emailCode: true });
  vi.mocked(sendEmailCode).mockResolvedValue();
  vi.mocked(signInWithEmailCode).mockResolvedValue({ verificationRequired: false });
  vi.mocked(rpc).mockResolvedValue({ needsSetup: false } as never);
  await renderEmail();
  expect(button("Use password")).toBeUndefined();
  expect(input("Name")).toBeNull();
  expect(input("Password")).toBeNull();
  await type(input("Email")!, " ada@example.test ");
  await press("Send Verification Code");
  expect(sendEmailCode).toHaveBeenCalledWith("ada@example.test");
  expect(host.textContent).toContain("Enter 6-Digit Code");
  expect(host.textContent).toContain("Resend in 02:00");
  expect(host.textContent).toContain("Check spam or promotions if not in inbox");
  expect(input("Code")).not.toBeNull();
  expect(host.textContent).not.toContain("Subscribe");
  expect(host.textContent).not.toContain("₹");

  await type(input("Code")!, "123456");
  await vi.waitFor(() =>
    expect(signInWithEmailCode).toHaveBeenCalledWith(
      "ada@example.test",
      "123456",
      mode === "up" ? "ada" : undefined,
    ),
  );
});

it("returns from the check-your-email step with the email kept", async () => {
  vi.mocked(passwordResetCapabilities).mockResolvedValue({ ...capabilities, emailCode: true });
  vi.mocked(sendEmailCode).mockResolvedValue();
  await renderEmail();
  await type(input("Email")!, "ada@example.test");
  await press("Send Verification Code");
  await press("Back");
  expect(host.textContent).not.toContain("Enter 6-Digit Code");
  expect(input("Email")!.value).toBe("ada@example.test");
  await press("Send Verification Code");
  expect(sendEmailCode).toHaveBeenCalledTimes(2);
});

it("hides sign up when the app cannot create accounts", async () => {
  vi.mocked(passwordResetCapabilities).mockResolvedValue({
    ...capabilities,
    registrationOpen: false,
  });
  await renderEmail();
  expect(button("Sign up")).toBeUndefined();
  expect(host.textContent).not.toContain("account?");
});

it("asks before a sign-in deletes the queue a rejected session kept", async () => {
  vi.mocked(confirmUnsentSendLoss).mockResolvedValue(false);
  vi.mocked(signIn).mockResolvedValue({ verificationRequired: false });
  await renderEmail();
  await type(input("Email")!, "ada@example.test");
  await type(input("Password")!, "example-password");
  await press("Sign in");
  expect(confirmUnsentSendLoss).toHaveBeenCalledExactlyOnceWith("sign-in");
  expect(signIn).not.toHaveBeenCalled();
  expect(router.replace).not.toHaveBeenCalled();

  vi.mocked(confirmUnsentSendLoss).mockResolvedValue(true);
  vi.mocked(rpc).mockResolvedValue({ needsSetup: false } as never);
  await press("Sign in");
  expect(signIn).toHaveBeenCalledExactlyOnceWith("ada@example.test", "example-password");
  expect(router.replace).toHaveBeenCalledWith("/");
});

it("asks an external sign-in before it deletes the kept queue", async () => {
  vi.mocked(passwordResetCapabilities).mockResolvedValue({ ...capabilities, sso: exampleSso });
  vi.mocked(confirmUnsentSendLoss).mockResolvedValue(false);
  await render();
  await press("Continue with Example");
  expect(confirmUnsentSendLoss).toHaveBeenCalledExactlyOnceWith("sign-in");
  expect(continueWithSso).not.toHaveBeenCalled();
});

it("ignores a second tap while an external sign-in waits on the queue check", async () => {
  vi.mocked(passwordResetCapabilities).mockResolvedValue({ ...capabilities, sso: exampleSso });
  const decide = deferred<boolean>();
  vi.mocked(confirmUnsentSendLoss).mockReturnValue(decide.promise);
  await render();
  const sso = ssoButtons()[0]!;
  await act(async () => sso.click());
  await act(async () => sso.click());
  expect(confirmUnsentSendLoss).toHaveBeenCalledOnce();

  await act(async () => decide.resolve(false));
  expect(continueWithSso).not.toHaveBeenCalled();
  expect(router.replace).not.toHaveBeenCalled();
  // Cancelling released the button, so a later attempt asks again.
  await press("Continue with Example");
  expect(confirmUnsentSendLoss).toHaveBeenCalledTimes(2);
});

it("hides password and forgot password when email code auth is enabled", async () => {
  vi.mocked(passwordResetCapabilities).mockResolvedValue({ ...capabilities, emailCode: true });
  await renderEmail();
  expect(button("Forgot password?")).toBeUndefined();
  expect(input("Password")).toBeNull();
  expect(input("Name")).toBeNull();
  expect(button("Send Verification Code")).toBeDefined();
});

it("signs in with the code the website hands back, without password state", async () => {
  route.code = "handed-code";
  vi.mocked(passwordResetCapabilities).mockResolvedValue({ ...capabilities, emailCode: true });
  vi.mocked(finishEmailLink).mockResolvedValue(true);
  vi.mocked(rpc).mockResolvedValue({ needsSetup: false } as never);
  await render();
  expect(finishEmailLink).toHaveBeenCalledExactlyOnceWith("handed-code");
  expect(router.setParams).toHaveBeenCalledWith({ code: undefined });
  expect(signIn).not.toHaveBeenCalled();
  expect(router.replace).toHaveBeenCalledWith("/");
});

it("stays on sign-in when the handed-back code is not for this device", async () => {
  route.code = "stray-code";
  vi.mocked(finishEmailLink).mockResolvedValue(false);
  await render();
  expect(finishEmailLink).toHaveBeenCalledExactlyOnceWith("stray-code");
  expect(router.replace).not.toHaveBeenCalled();
});

it("keeps the password form without code sign-in", async () => {
  await renderEmail();
  expect(host.querySelector('input[type="password"]')).not.toBeNull();
  expect(button("Use password")).toBeUndefined();
  expect(button("Use email code")).toBeUndefined();
});

it("opens the app after link sign-in without server setup", async () => {
  route.code = "handed-code";
  vi.mocked(passwordResetCapabilities).mockResolvedValue({ ...capabilities, emailCode: true });
  vi.mocked(finishEmailLink).mockResolvedValue(true);
  vi.mocked(rpc).mockResolvedValue({ needsSetup: true } as never);
  await render();
  expect(rpc).not.toHaveBeenCalledWith("integrationSetup/get");
  expect(router.replace).toHaveBeenCalledWith("/");
});

it("asks the signup survey before opening the app", async () => {
  route.code = "handed-code";
  vi.mocked(passwordResetCapabilities).mockResolvedValue({ ...capabilities, emailCode: true });
  vi.mocked(finishEmailLink).mockResolvedValue(true);
  vi.mocked(rpc).mockResolvedValue({ needsSignupSurvey: true } as never);
  await render();
  expect(rpc).toHaveBeenCalledWith("me", undefined, expect.anything());
  expect(router.replace).toHaveBeenCalledWith("/signup-survey");
});

function buttonNamed(label: string) {
  return [...host.querySelectorAll("button")].find((button) => button.textContent === label);
}

it("does not offer passkey sign-in or a custom server link on mobile sign-in", async () => {
  vi.mocked(passwordResetCapabilities).mockResolvedValue({
    ...capabilities,
    passkeyRpId: "example.invalid",
  });
  await render();
  expect(button("Continue with passkey")).toBeUndefined();
  expect(buttonNamed("Sign in with passkey")).toBeUndefined();
  expect(host.textContent).not.toContain("Use a custom server");

  await press("Continue with email");
  expect(buttonNamed("Sign in with passkey")).toBeUndefined();
  expect(host.textContent).not.toContain("Use a custom server");
});

it.each(["in", "up"])(
  "reveals and hides the password in %s mode without changing it",
  async (mode) => {
    route.mode = mode;
    await renderEmail();
    const password = input("Password")!;
    await type(password, "example-password");
    expect(password.type).toBe("password");
    expect(password.autocomplete).toBe(mode === "in" ? "current-password" : "new-password");

    await act(async () =>
      host.querySelector<HTMLButtonElement>('button[aria-label="Show password"]')!.click(),
    );
    expect(password.type).toBe("text");
    expect(password.value).toBe("example-password");

    await act(async () =>
      host.querySelector<HTMLButtonElement>('button[aria-label="Hide password"]')!.click(),
    );
    expect(password.type).toBe("password");
    expect(password.value).toBe("example-password");

    await act(async () =>
      host.querySelector<HTMLButtonElement>('button[aria-label="Show password"]')!.click(),
    );
    // The last matching action switches modes rather than submitting the form.
    await act(async () =>
      [...host.querySelectorAll("button")]
        .findLast((button) => button.textContent === (mode === "in" ? "Sign up" : "Sign in"))!
        .click(),
    );
    expect(input("Password")!.type).toBe("password");
  },
);

it("hides a revealed password after switching servers", async () => {
  await renderEmail();
  await type(input("Password")!, "example-password");
  await act(async () =>
    host.querySelector<HTMLButtonElement>('button[aria-label="Show password"]')!.click(),
  );
  expect(input("Password")!.type).toBe("text");

  server.base = "https://other.invalid";
  await act(async () => server.refocus());
  await press("Continue with email");
  expect(input("Password")!.type).toBe("password");
  expect(input("Password")!.value).toBe("example-password");
});

it.each(["in", "up"])(
  "returns to the pending share after password authentication (%s)",
  async (mode) => {
    route.mode = mode;
    route.waiting = true;
    vi.mocked(signUp).mockResolvedValue({ verificationRequired: false });
    await renderEmail();
    await type(input("Email")!, "share@example.test");
    await type(input("Password")!, "test-password-123");
    await act(async () =>
      host.querySelector<HTMLButtonElement>('button[data-prominence="primary"]')!.click(),
    );
    expect(router.replace).toHaveBeenCalledWith("/share");
  },
);

it("returns to the pending share after SSO", async () => {
  route.waiting = true;
  vi.mocked(passwordResetCapabilities).mockResolvedValue({ ...capabilities, sso: exampleSso });
  vi.mocked(continueWithSso).mockResolvedValue(true);
  await render();
  await press("Continue with Example");
  expect(continueWithSso).toHaveBeenCalledWith("sign-in", "oidc");
  expect(router.replace).toHaveBeenCalledWith("/share");
});

it("returns an existing session to the pending share", async () => {
  route.waiting = true;
  vi.mocked(settledSessionToken).mockResolvedValueOnce("fake-session");
  await render();
  expect(route.redirect).toHaveBeenCalledWith("/share");
});

it("shows Forgot password? when email reset is disabled and explains why", async () => {
  vi.mocked(passwordResetCapabilities).mockResolvedValue({
    ...capabilities,
    passwordReset: false,
    resetUrl: null,
  });
  await renderEmail();
  const forgot = button("Forgot password?");
  expect(forgot).toBeDefined();
  act(() => forgot!.click());
  expect(host.textContent).toContain(
    "Password reset emails aren’t enabled on this server because outgoing email isn’t configured.",
  );
  expect(input("Email")).toBeNull();
  expect(button("Back to sign in")).toBeDefined();

  // Switching to a provider-only server leaves forgot mode so its sign-in button is reachable.
  vi.mocked(passwordResetCapabilities).mockResolvedValue({
    passwordAuth: false,
    passwordReset: false,
    resetUrl: null,
    sso: exampleSso,
  });
  server.base = "https://sso-only.invalid";
  await act(async () => server.refocus());
  expect(button("Continue with Example")).toBeDefined();
});
