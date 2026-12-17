import { DEFAULT_COMPUTER_SCREEN } from "@rakazo/core";
import type { ComputerProviderDefinition } from "../../../computers/computer-provider-descriptor.js";
import { raw } from "../../../computers/computer-provider-descriptor.js";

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
    if (!trimmed) throw new Error("E2B API key is required");
    const domain = process.env.E2B_DOMAIN?.trim() || "e2b.app";
    const response = await fetchImpl(`https://api.${domain}/sandboxes?limit=1`, {
      headers: { "X-API-KEY": trimmed },
      signal,
    });
    if (response.status === 401 || response.status === 403) {
      throw new Error("Invalid E2B API key");
    }
    if (!response.ok) {
      throw new Error(`E2B verification failed (HTTP ${response.status})`);
    }
  },
  async create(opts) {
    const { E2BSandboxProvider } = await import("./e2b-sandbox.js");
    return new E2BSandboxProvider(opts.e2bApiKey!);
  },
};
