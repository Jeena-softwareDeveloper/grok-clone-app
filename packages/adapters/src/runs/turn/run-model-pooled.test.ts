import { describe, expect, it, vi } from "vitest";
import type { ExecutorDeps } from "../executor/executor-deps.js";
import { resolveModelKey } from "./run-model.js";

describe("a hosted call on a pooled key", () => {
  it("keeps the saved credential id with the resolved key", async () => {
    const deps = {
      billingEnabled: false,
      prisma: {
        deploymentSettings: { findUnique: vi.fn(async () => ({ saasMode: "hosted_only" })) },
        deploymentCredential: {
          findMany: vi.fn(async () => [
            { id: "cred-google", provider: "google", ciphertext: "sealed-google" },
          ]),
        },
        space: { findFirst: vi.fn(async () => null) },
      },
      secretStore: { load: vi.fn(async () => JSON.stringify({ key: "fake-google-key" })) },
    } as unknown as ExecutorDeps;

    const resolved = await resolveModelKey(
      deps,
      "member-example",
      "space-example",
      null,
      "google",
      "gemini-2.5-flash",
      undefined,
      { adminSettings: { saasMode: "hosted_only" } },
    );

    expect(resolved.apiKey).toBe("fake-google-key");
    expect(resolved.deploymentCredentialId).toBe("cred-google");
  });
});
