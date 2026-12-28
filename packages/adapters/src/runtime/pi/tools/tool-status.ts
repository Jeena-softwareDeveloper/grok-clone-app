import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { AgentRuntimeEvent, ConnectorTool } from "@rakazo/adapter-kit";
import { USE_TOOL } from "../../../tools/builtin.tool-definition.js";
import {
  TOOL_STATUS_FIELD,
  TOOL_STATUS_TOOLS,
} from "../../../tools/tool-status.tool-definition.js";
import { sanitizeSensitiveText } from "../pi-runtime-errors.js";

type ToolActivityEvent = Extract<AgentRuntimeEvent, { type: "progress" }>;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

export function hasToolStatus(tool: ConnectorTool | undefined): boolean {
  if (!tool || tool.route || !TOOL_STATUS_TOOLS.has(tool.name)) return false;
  return record(tool.inputSchema.properties)[TOOL_STATUS_FIELD] !== undefined;
}

/** A missing or malformed status never fails the call, and the tool runs without it. */
export function withToolStatusArgument(tool: ConnectorTool, agentTool: AgentTool): AgentTool {
  if (!hasToolStatus(tool)) return agentTool;
  return {
    ...agentTool,
    prepareArguments: (args) => {
      const prepared = record(agentTool.prepareArguments?.(args) ?? args);
      const status = record(args)[TOOL_STATUS_FIELD];
      return { ...prepared, [TOOL_STATUS_FIELD]: typeof status === "string" ? status : "" };
    },
    execute: (id, params, ...rest) => {
      const { [TOOL_STATUS_FIELD]: _status, ...args } = record(params);
      return agentTool.execute(id, args, ...rest);
    },
  };
}

function toolStatus(
  toolName: string,
  args: unknown,
  findTool: (name: string) => ConnectorTool | undefined,
): string | undefined {
  const call = record(args);
  if (toolName === USE_TOOL) return toolStatus(String(call.name), call.arguments, findTool);
  const entering = toolName === "enter_computer_mode";
  if (!entering && !hasToolStatus(findTool(toolName))) return undefined;
  const status = entering ? call.goal : call[TOOL_STATUS_FIELD];
  return typeof status === "string" ? sanitizeSensitiveText(status).trim() : "";
}

/** The working line for a tool call that just started. */
export function toolActivityEvent(
  toolName: string,
  args: unknown,
  text: string,
  detail: string,
  findTool: (name: string) => ConnectorTool | undefined,
): ToolActivityEvent {
  const status = toolStatus(toolName, args, findTool);
  const tool = findTool(toolName === USE_TOOL ? String(record(args).name) : toolName);
  return {
    type: "progress",
    text,
    activity: true,
    phase: "tool",
    // A connected app's own label is readable as it is; clients show a line that matches it.
    detail: tool?.label ? text : detail,
    ...(status === undefined ? {} : { status }),
  };
}
