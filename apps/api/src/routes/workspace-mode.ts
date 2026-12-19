import type { Actor } from "@rakazo/contracts";
import { UpdateWorkspaceModeInputSchema } from "@rakazo/contracts";
import type { Hono } from "hono";
import { isTrustedOrigin } from "../auth/trusted-origins.js";
import { readBoundedBody } from "../http/http-body.js";
import type { RouterDeps } from "../router.js";
import {
  getWorkspaceModeState,
  updateWorkspaceMode,
  WorkspaceModeError,
} from "../spaces/workspace-mode.js";

const WORKSPACE_MODE_PATH = "/api/workspace/mode";
const MAX_BODY_BYTES = 16 * 1024;

export function mountWorkspaceModeRoutes(
  app: Hono,
  deps: Pick<RouterDeps, "prisma" | "events"> & {
    sessionActor: (request: Request) => Promise<Actor | null>;
    env: Parameters<typeof isTrustedOrigin>[1] & Pick<RouterDeps["env"], "adminEmails">;
  },
): void {
  app.get(WORKSPACE_MODE_PATH, async (c) => {
    const actor = await deps.sessionActor(c.req.raw);
    if (!actor) return c.json({ error: "Unauthorized", code: "UNAUTHORIZED" }, 401);
    const organizationId = c.req.query("organizationId")?.trim() || undefined;
    try {
      const state = await getWorkspaceModeState(deps, actor, organizationId);
      return c.json(state, 200);
    } catch (error) {
      if (error instanceof WorkspaceModeError) {
        return c.json(
          { error: error.message, code: error.code, field: error.field, ...error.details },
          error.status,
        );
      }
      throw error;
    }
  });

  app.put(WORKSPACE_MODE_PATH, async (c) => {
    const origin = c.req.header("origin");
    if (origin && !isTrustedOrigin(origin, deps.env)) {
      return c.json({ error: "Untrusted origin", code: "FORBIDDEN" }, 403);
    }
    const actor = await deps.sessionActor(c.req.raw);
    if (!actor) return c.json({ error: "Unauthorized", code: "UNAUTHORIZED" }, 401);

    const raw = await readBoundedBody(c.req.raw, MAX_BODY_BYTES);
    if (raw === null) {
      return c.json({ error: "Payload too large", code: "PAYLOAD_TOO_LARGE" }, 413);
    }
    let body: unknown;
    try {
      body = raw.trim() ? JSON.parse(raw) : {};
    } catch {
      return c.json({ error: "Invalid JSON payload", code: "INVALID_JSON" }, 400);
    }
    const parsed = UpdateWorkspaceModeInputSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: parsed.error.issues[0]?.message ?? "Invalid workspace mode request.",
          code: "INVALID_INPUT",
          field: String(parsed.error.issues[0]?.path[0] ?? ""),
        },
        400,
      );
    }
    try {
      const state = await updateWorkspaceMode(deps, actor, parsed.data);
      return c.json(state, 200);
    } catch (error) {
      if (error instanceof WorkspaceModeError) {
        return c.json(
          { error: error.message, code: error.code, field: error.field, ...error.details },
          error.status,
        );
      }
      throw error;
    }
  });
}
