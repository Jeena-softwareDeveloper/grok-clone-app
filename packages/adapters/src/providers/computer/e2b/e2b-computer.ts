import { ClientError, DEFAULT_COMPUTER_SCREEN, deadlineSignal, isTimeoutError } from "@rakazo/core";
import type { ComputerProviderDefinition } from "../../../computers/computer-provider-descriptor.js";
import { raw } from "../../../computers/computer-provider-descriptor.js";

const E2B_KEY_PREFIX = "e2b_";
const VERIFY_TIMEOUT_MS = 10_000;

export const e2bComputer: ComputerProviderDefinition = {
  capabilities: {
    terminal: true,
    inPlaceUpdate: true,
    nativeShell: false,
    runsOnUserMachine: false,
    screen: DEFAULT_COMPUTER_SCREEN,
    serverHomeMount: "never",
    serverOwnsStoredTeamHome: true,
    storedHomeIsBackup: false,
    remoteDiskMount: "in-guest",
  },
  env: { e2bApiKey: { name: "E2B_API_KEY", read: raw, required: true } },
  settings: {
    displayName: "E2B",
    fields: [{ key: "apiKey", option: "e2bApiKey", label: "API key", kind: "secret" }],
  },
  async verifyApiKey(apiKey, fetchImpl = fetch, signal) {
    const trimmed = apiKey.trim();
    if (!trimmed) throw new ClientError("BAD_REQUEST", "Enter the E2B API key.");
    if (!trimmed.startsWith(E2B_KEY_PREFIX)) {
      throw new ClientError(
        "BAD_REQUEST",
        `Invalid E2B API key format: E2B keys start with ${E2B_KEY_PREFIX}. Copy one from the API Keys tab of the E2B dashboard.`,
      );
    }
    // The same host and header the E2B SDK uses: `https://api.<domain>` with `X-API-KEY`, listing
    // one sandbox through the v2 list call, the cheapest request that needs a valid key.
    const domain = process.env.E2B_DOMAIN?.trim() || "e2b.app";
    let response: Response;
    try {
      response = await fetchImpl(`https://api.${domain}/v2/sandboxes?limit=1`, {
        headers: { "X-API-KEY": trimmed },
        signal: deadlineSignal(VERIFY_TIMEOUT_MS, signal),
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new ClientError(
        "SERVICE_UNAVAILABLE",
        isTimeoutError(error)
          ? "E2B did not answer in time, so the key could not be checked. Try again in a moment."
          : "Could not reach E2B to check the key. Check this server's network access to E2B and try again.",
        "SERVICE_UNAVAILABLE",
        { cause: error },
      );
    }
    if (response.status === 401 || response.status === 403) {
      throw new ClientError(
        "BAD_REQUEST",
        `Invalid E2B API key: E2B rejected it (HTTP ${response.status}). Check it was copied in full and has not been revoked.`,
      );
    }
    if (!response.ok) {
      throw new ClientError(
        "SERVICE_UNAVAILABLE",
        `E2B answered with an unexpected status (HTTP ${response.status}), so the key could not be checked. Try again later.`,
      );
    }
  },
  async create(opts) {
    const { E2BSandboxProvider } = await import("./e2b-sandbox.js");
    return new E2BSandboxProvider(opts.e2bApiKey!);
  },
};
