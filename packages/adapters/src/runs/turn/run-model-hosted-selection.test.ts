import { describe, expect, it, vi } from "vitest";
import type { ExecutorDeps } from "../executor/executor-deps.js";
import { selectConfiguredRunModel } from "./run-model.js";

const scope = { userId: "member-example", spaceId: "space-example" };

describe("hosted run model selection", () => {
  it("ignores a personal override on a hosted-only deployment", async () => {
    const deps = {
      billingEnabled: true,
      deploymentModelConfigured: true,
      prisma: {
        deploymentSettings: {
          findUnique: vi.fn(async () => ({
            saasMode: "hosted_only",
            defaultModelProvider: "google",
            defaultModelId: "gemini-2.5-flash",
          })),
        },
        deploymentCredential: { findMany: vi.fn(async () => []) },
      },
    } as unknown as ExecutorDeps;

    const selected = await selectConfiguredRunModel(deps, scope, {
      override: {
        modelProvider: "openai",
        modelId: "gpt-4.1",
        modelCredentialId: "cred-personal",
        thinkingLevel: null,
      },
      overrideCredential: {
        id: "cred-personal",
        provider: "openai",
      } as never,
      main: {
        provider: "openai",
        modelId: "gpt-4.1",
        credential: { id: "cred-personal" },
      } as never,
      settings: {
        saasMode: "hosted_only",
        defaultModelProvider: "google",
        defaultModelId: "gemini-2.5-flash",
      },
    });

    expect(selected).toMatchObject({ provider: "google", id: "gemini-2.5-flash" });
  });

  it("falls back to the first hosted model when the deployment default is missing", async () => {
    const deps = {
      billingEnabled: true,
      deploymentModelConfigured: false,
      prisma: {
        deploymentSettings: {
          findUnique: vi.fn(async () => ({ saasMode: "hosted_only" })),
        },
        deploymentCredential: {
          findMany: vi.fn(async () => [
            { provider: "anthropic", allowedModels: ["claude-sonnet-5"] },
          ]),
        },
      },
    } as unknown as ExecutorDeps;

    const selected = await selectConfiguredRunModel(deps, scope, {
      override: {
        modelProvider: "openai",
        modelId: "gpt-4.1",
        modelCredentialId: "cred-personal",
        thinkingLevel: null,
      },
      overrideCredential: { id: "cred-personal", provider: "openai" } as never,
      main: null,
      settings: { saasMode: "hosted_only" },
    });

    expect(selected).toMatchObject({ provider: "anthropic", id: "claude-sonnet-5" });
  });

  it("keeps a Space lock on a hosted-only deployment", async () => {
    const deps = {
      billingEnabled: true,
      deploymentModelConfigured: true,
      prisma: {
        deploymentSettings: {
          findUnique: vi.fn(async () => ({
            saasMode: "hosted_only",
            defaultModelProvider: "google",
            defaultModelId: "gemini-2.5-flash",
          })),
        },
        deploymentCredential: { findMany: vi.fn(async () => []) },
      },
    } as unknown as ExecutorDeps;

    const selected = await selectConfiguredRunModel(deps, scope, {
      override: {
        modelProvider: "google",
        modelId: "gemini-2.5-pro",
        modelCredentialId: null,
        thinkingLevel: null,
      },
      overrideCredential: null,
      main: null,
      settings: {
        saasMode: "hosted_only",
        defaultModelProvider: "google",
        defaultModelId: "gemini-2.5-flash",
      },
      honorSpaceLock: true,
    });

    expect(selected).toMatchObject({ provider: "google", id: "gemini-2.5-pro" });
  });
});
