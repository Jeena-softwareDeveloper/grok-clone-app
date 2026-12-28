import type { Model } from "@earendil-works/pi-ai";
import { validateToolArguments } from "@earendil-works/pi-ai";
import type { AgentRunRequest } from "@rakazo/adapter-kit";
import { expect, it } from "vitest";
import { builtinAgentTools, USE_TOOL } from "../../../tools/builtin.tool-definition.js";
import type { ToolHost } from "./pi-runtime-tools.js";
import { toAgentTools } from "./pi-runtime-tools.js";
import { toolActivityEvent } from "./tool-status.js";

const builtin = (name: string) => builtinAgentTools.find((tool) => tool.name === name)!;

function hostFor(executeTool: AgentRunRequest["executeTool"]): ToolHost {
  const config = { provider: "test", id: "test" };
  const model = {} as Model<"openai-completions">;
  const models = {} as ToolHost["models"];
  return {
    request: {
      runId: "run",
      botId: "bot",
      threadId: "thread",
      model: config,
      prompt: "Compare apps.",
      instructions: "",
      history: [],
      tools: [],
      executeTool,
    },
    activeModel: { config, model, models, apiKey: undefined },
    models,
    model,
    apiKey: undefined,
    queue: { push: () => {}, fail: () => {}, close: () => {}, async *iterate() {} },
    toolCallBudget: { count: 0, exceeded: false, limit: 0, inFlight: 0 },
    toolCallSeq: { value: 0 },
    providerToolCallIds: new Map(),
    abortTurn: () => {},
    signal: new AbortController().signal,
    pausePending: false,
    pendingShells: [],
  };
}

it.each([
  ["shell", { command: "ls" }],
  ["web_search", { query: "fitness apps" }],
])("runs %s without its status, whether or not one was given", async (name, args) => {
  const ran: unknown[] = [];
  const [tool] = toAgentTools(
    [builtin(name)],
    hostFor(async (_name, callArgs) => {
      ran.push(callArgs);
      return { ok: true };
    }),
  );
  expect((tool!.parameters as { required?: string[] }).required).toContain("status");
  for (const given of [{ ...args, status: "Comparing apps" }, args, { ...args, status: 4 }]) {
    const validated = validateToolArguments(tool!, {
      type: "toolCall",
      id: "1",
      name,
      arguments: tool!.prepareArguments!(given) as never,
    });
    await tool!.execute("1", validated);
  }
  expect(ran).toEqual([args, args, args]);
});

it("sends a work tool's status with its activity line", () => {
  const event = (name: string, args: unknown) =>
    toolActivityEvent(name, args, "step", "detail", (each) =>
      builtinAgentTools.find((tool) => tool.name === each),
    );
  expect(event("computer_act", { actions: [], status: " Comparing apps " }).status).toBe(
    "Comparing apps",
  );
  expect(
    event(USE_TOOL, { name: "web_fetch", arguments: { status: "Reading reviews" } }),
  ).toMatchObject({
    status: "Reading reviews",
  });
  expect(event("enter_computer_mode", { goal: "Check the store" }).status).toBe("Check the store");
  expect(event("shell", { command: "ls" }).status).toBe("");
  expect(event("remember", { status: "ignored" })).not.toHaveProperty("status");
});
