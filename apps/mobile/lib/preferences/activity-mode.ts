import * as SecureStore from "expo-secure-store";

/** Persisted Codex-style recency mode for home activity sections. Default off. */
export const ACTIVITY_MODE_KEY = "rakazo.activity-mode";

export async function loadActivityMode(): Promise<boolean> {
  try {
    return (await SecureStore.getItemAsync(ACTIVITY_MODE_KEY)) === "1";
  } catch {
    return false;
  }
}
