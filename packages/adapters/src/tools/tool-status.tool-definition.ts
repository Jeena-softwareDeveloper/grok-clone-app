import type { ConnectorTool } from "@rakazo/adapter-kit";

export const TOOL_STATUS_FIELD = "status";

/** Work whose own arguments do not tell the person what the bot is doing. */
export const TOOL_STATUS_TOOLS: ReadonlySet<string> = new Set([
  "computer_observe",
  "computer_act",
  "browser_navigate",
  "browser_snapshot",
  "browser_act",
  "list_files",
  "read_file",
  "write_file",
  "shell",
  "user_computer_shell",
  "user_computer_observe",
  "user_computer_act",
  "open_path",
  "launch_app",
  "web_search",
  "web_fetch",
]);

const STATUS_PARAMETER = {
  type: "string",
  description: 'Plain words on what this step is for, like "Comparing app ratings".',
};

/** Asks the model to say what each call of these tools is for. */
export function withToolStatus(tools: ConnectorTool[]): ConnectorTool[] {
  return tools.map((tool) => {
    if (!TOOL_STATUS_TOOLS.has(tool.name)) return tool;
    const { properties, required } = tool.inputSchema as {
      properties?: Record<string, unknown>;
      required?: string[];
    };
    return {
      ...tool,
      inputSchema: {
        ...tool.inputSchema,
        properties: { ...properties, [TOOL_STATUS_FIELD]: STATUS_PARAMETER },
        required: [...(required ?? []), TOOL_STATUS_FIELD],
      },
    };
  });
}
