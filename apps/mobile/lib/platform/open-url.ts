import { bestEffort } from "@rakazo/logging/best-effort";
import { Linking, Platform } from "react-native";

/**
 * Opens a link outside the app. The system can refuse even a web page (no default browser,
 * restrictions, an app switch in progress), so a web page then opens in the in-app browser.
 * Only a web address reaches the opener: another scheme can start an app or a privileged action.
 */
export async function openExternalUrl(url: string): Promise<void> {
  if (!/^https?:\/\//i.test(url)) return;
  const opened = await bestEffort(
    "open link",
    // The executor turns an opener that throws synchronously into a rejection.
    new Promise((resolve) => resolve(Linking.openURL(url))).then(() => true),
  );
  if (opened) return;
  await bestEffort(
    "open link in browser",
    import("expo-web-browser").then((browser) => browser.openBrowserAsync(url)),
  );
}

/**
 * Opens the mail inbox, not a new message. Android `mailto:` starts the composer, so the
 * native inbox intent is used there. A development reload can ship this JS before the
 * native module is in the installed app; Gmail's verified app link then opens the Gmail app.
 * iOS `message://` already lands on the inbox.
 */
export async function openMailInbox(): Promise<void> {
  if (Platform.OS === "android") {
    if (await openAndroidMailInbox()) return;
    throw new Error("Could not open the mail app");
  }
  const opened = await bestEffort(
    "open the mail inbox",
    new Promise((resolve) => resolve(Linking.openURL("message://"))).then(() => true),
  );
  if (!opened) throw new Error("Could not open the mail app");
}

async function openAndroidMailInbox(): Promise<boolean> {
  const nativeOpened = await bestEffort(
    "open the mail inbox",
    import("expo-modules-core").then(
      ({ requireOptionalNativeModule }) =>
        requireOptionalNativeModule<{ openInbox(): boolean }>("RakazoMailInbox")?.openInbox() ===
        true,
    ),
  );
  if (nativeOpened) return true;
  // googlegmail:// is not registered by Gmail on Android. The app link is.
  return openUrl("https://gmail.app.goo.gl");
}

async function openUrl(url: string): Promise<boolean> {
  return (
    (await bestEffort(
      "open Gmail",
      new Promise((resolve) => resolve(Linking.openURL(url))).then(() => true),
    )) === true
  );
}

/** Opens the system mail composer for a fixed support address. Returns false if unavailable. */
export async function openMailto(address: string): Promise<boolean> {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return false;
  const opened = await bestEffort(
    "open mail composer",
    new Promise((resolve) => resolve(Linking.openURL(`mailto:${address}`))).then(() => true),
  );
  return opened === true;
}
