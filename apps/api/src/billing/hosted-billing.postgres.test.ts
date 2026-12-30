import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runAsSystem } from "@rakazo/db";
import { expect, it } from "vitest";
import { discardBotIntroRun } from "../../../../packages/testkit/src/discard-bot-intro.js";
import { sessionCookieHeader } from "../../../../packages/testkit/src/index.js";
import { createApp } from "../app.js";

const databaseUrl = process.env.VERIFY_DATABASE === "1" ? process.env.DATABASE_URL : undefined;
const origin = "http://127.0.0.1:5173";

it.skipIf(!databaseUrl)(
  "serves public plans and holds a hosted Base workspace to one bot and no personal model keys",
  async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "jeenora-hosted-billing-"));
    const handles = await createApp({
      databaseUrl: databaseUrl!,
      dataDir,
      sandboxProvider: "fake",
      agentRuntime: "scripted",
      wakeupDriver: "memory",
      signupsEnabled: "true",
      webOrigin: origin,
      authUrl: origin,
    });
    try {
      await runAsSystem("hosted billing fixture", () =>
        handles.prisma.deploymentSettings.upsert({
          where: { id: "default" },
          create: { id: "default", saasMode: "hosted_only" },
          update: { saasMode: "hosted_only" },
        }),
      );

      const plans = await handles.app.request("/api/public/plans");
      expect(plans.status).toBe(200);
      const body = (await plans.json()) as { plans: Array<{ id: string; name: string }> };
      expect(body.plans.map((plan) => plan.id)).toEqual(expect.arrayContaining(["pro", "max"]));
      expect(JSON.stringify(body)).not.toMatch(/providerPlan/);

      const signup = await handles.app.request("/api/auth/sign-up/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin },
        body: JSON.stringify({
          email: `hosted-billing-${Date.now()}@example.test`,
          password: "test-password-123",
          name: "Hosted billing",
        }),
      });
      expect(signup.status).toBeLessThan(400);
      const cookie = sessionCookieHeader(signup);
      const call = (procedure: string, json: unknown = {}) =>
        handles.app.request(`/rpc/${procedure}`, {
          method: "POST",
          headers: { "content-type": "application/json", cookie, origin },
          body: JSON.stringify({ json }),
        });

      const listed = await call("bots/list");
      expect(listed.status).toBe(200);
      const existing = ((await listed.json()) as { json: Array<{ id: string }> }).json;
      if (existing.length === 0) {
        const first = await call("bots/create", {
          name: "Hosted fixture",
          title: "",
          description: "",
          instructions: "Stay on Base.",
          notifyOnFinish: false,
        });
        expect(first.status).toBe(200);
        const botId = ((await first.json()) as { json: { id: string } }).json.id;
        await discardBotIntroRun(handles, cookie, botId);
      }

      const second = await call("bots/create", {
        name: "Second hosted bot",
        title: "",
        description: "",
        instructions: "Should be refused.",
        notifyOnFinish: false,
      });
      expect(second.status).toBe(403);
      expect(await second.text()).toContain("Base includes one bot");

      const connect = await call("models/connect", {
        provider: "openai",
        apiKey: "sk-test-not-a-real-key",
      });
      expect(connect.status).toBe(403);
      expect(await connect.text()).toContain("Personal model credentials are disabled");
    } finally {
      await handles.stop();
      await rm(dataDir, { recursive: true, force: true });
    }
  },
);
