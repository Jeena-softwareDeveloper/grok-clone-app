import { beforeEach, expect, it, vi } from "vitest";
import { openExternalUrl, openMailInbox } from "./open-url";

const mocks = vi.hoisted(() => ({
  openURL: vi.fn(),
  openBrowserAsync: vi.fn(),
  openInbox: vi.fn(() => true),
  native: true,
  os: "ios" as "ios" | "android",
}));
vi.mock("react-native", () => ({
  Linking: { openURL: mocks.openURL },
  Platform: {
    get OS() {
      return mocks.os;
    },
  },
}));
vi.mock("expo-web-browser", () => ({ openBrowserAsync: mocks.openBrowserAsync }));
vi.mock("expo-modules-core", () => ({
  requireOptionalNativeModule: () => (mocks.native ? { openInbox: mocks.openInbox } : null),
}));

beforeEach(() => {
  mocks.os = "ios";
  mocks.native = true;
  mocks.openInbox.mockReset().mockReturnValue(true);
  mocks.openURL.mockReset().mockResolvedValue(true);
  mocks.openBrowserAsync.mockReset().mockResolvedValue({ type: "opened" });
});

it("opens a link through the system", async () => {
  await openExternalUrl("https://example.test/terms/");
  expect(mocks.openURL).toHaveBeenCalledWith("https://example.test/terms/");
  expect(mocks.openBrowserAsync).not.toHaveBeenCalled();
});

it("opens a web page the system refuses in the in-app browser", async () => {
  mocks.openURL.mockRejectedValue(new Error("Unable to open URL: https://example.test/terms/"));
  await openExternalUrl("https://example.test/terms/");
  expect(mocks.openBrowserAsync).toHaveBeenCalledWith("https://example.test/terms/");
});

it("falls back when the system opener throws instead of rejecting", async () => {
  mocks.openURL.mockImplementation(() => {
    throw new Error("Could not open URL");
  });
  await openExternalUrl("https://example.test/terms/");
  expect(mocks.openBrowserAsync).toHaveBeenCalledWith("https://example.test/terms/");
});

it("never hands another scheme to the system opener", async () => {
  await openExternalUrl("javascript:alert(1)");
  await openExternalUrl("file:///etc/passwd");
  await openExternalUrl("rakazo://auth/callback?token=secret");
  expect(mocks.openURL).not.toHaveBeenCalled();
  expect(mocks.openBrowserAsync).not.toHaveBeenCalled();
});

it("opens the mail inbox instead of a new message", async () => {
  await openMailInbox();
  expect(mocks.openURL).toHaveBeenCalledExactlyOnceWith("message://");
  expect(mocks.openInbox).not.toHaveBeenCalled();

  mocks.os = "android";
  mocks.openURL.mockClear();
  await openMailInbox();
  expect(mocks.openInbox).toHaveBeenCalledOnce();
  expect(mocks.openURL).not.toHaveBeenCalled();
});

it("opens Gmail when the Android inbox module is missing", async () => {
  mocks.os = "android";
  mocks.native = false;
  await openMailInbox();
  expect(mocks.openInbox).not.toHaveBeenCalled();
  expect(mocks.openURL).toHaveBeenCalledExactlyOnceWith("https://gmail.app.goo.gl");
});

it("settles without a browser fallback when nothing can open the link", async () => {
  mocks.openURL.mockRejectedValue(new Error("No Activity found to handle Intent"));
  await expect(openExternalUrl("example")).resolves.toBeUndefined();
  expect(mocks.openBrowserAsync).not.toHaveBeenCalled();
  mocks.openBrowserAsync.mockRejectedValue(new Error("no browser"));
  await expect(openExternalUrl("https://example.test/")).resolves.toBeUndefined();
});
