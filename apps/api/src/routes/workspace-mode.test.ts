import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { auditMock, homeOrgMock, creditMock } = vi.hoisted(() => ({
  auditMock: vi.fn(async () => undefined),
  homeOrgMock: vi.fn(async () => "org-1"),
  creditMock: vi.fn(async () => ({ balanceMicros: 0n })),
}));

vi.mock("@rakazo/db", async (original) => {
  const actual = (await original()) as object;
  return {
    ...actual,
    homeOrganizationId: homeOrgMock,
    recordAuditEvent: auditMock,
    unexpiredCreditAccount: creditMock,
    runAsSystem: async <T>(_reason: string, run: () => Promise<T>) => run(),
  };
});

import { mountWorkspaceModeRoutes } from "./workspace-mode.js";

function createTestHarness(initial?: {
  role?: string;
  email?: string;
  adminEmails?: string[];
  byokTier?: string | null;
  billingStatus?: string | null;
  balanceMicros?: bigint;
  workspaceMode?: "single" | "multi_worker";
  maxWorkers?: number;
}) {
  let state = {
    id: "org-1",
    name: "Acme",
    workspaceMode: initial?.workspaceMode ?? "single",
    maxWorkers: initial?.maxWorkers ?? 1,
    suspendedAt: null as Date | null,
    billing: {
      status: initial?.billingStatus ?? "active",
      byokTier: initial?.byokTier ?? "pro",
      creditAmountCents: null as number | null,
      seats: 1,
    },
    modelCredits: {
      balanceMicros: initial?.balanceMicros ?? 10_000_000n,
      byokFreeUntil: null as Date | null,
      freeByokTiers: [] as Array<{ tier: string; expiresAt: Date }>,
    },
  };
  creditMock.mockImplementation(async () => ({ balanceMicros: state.modelCredits.balanceMicros }));

  const prisma = {
    member: {
      findFirst: vi.fn(async () => ({ role: initial?.role ?? "owner" })),
    },
    user: {
      findUnique: vi.fn(async () => ({
        email: initial?.email ?? "owner@example.test",
        emailVerified: true,
      })),
    },
    organization: {
      findFirst: vi.fn(async () => state),
      update: vi.fn(async (args: { data: { workspaceMode: string; maxWorkers: number } }) => {
        state = {
          ...state,
          workspaceMode: args.data.workspaceMode as "single" | "multi_worker",
          maxWorkers: args.data.maxWorkers,
        };
        return state;
      }),
    },
  } as unknown as Parameters<typeof mountWorkspaceModeRoutes>[1]["prisma"];

  const app = new Hono();
  mountWorkspaceModeRoutes(app, {
    prisma,
    events: { publishOrganizationChange: vi.fn(async () => undefined) } as never,
    sessionActor: async (req) =>
      req.headers.get("authorization") === "Bearer ok"
        ? {
            userId: "user-1",
            spaceId: "space-1",
            email: initial?.email ?? "owner@example.test",
            isDeploymentOwner: false,
          }
        : null,
    env: {
      webOrigin: "http://127.0.0.1:5173",
      adminEmails: initial?.adminEmails ?? [],
    } as never,
  });

  const request = (method: "GET" | "PUT", body?: unknown, auth = true) =>
    app.request("/api/workspace/mode", {
      method,
      headers: {
        ...(auth ? { authorization: "Bearer ok" } : {}),
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

  return { request, getState: () => state };
}

describe("PUT & GET /api/workspace/mode", () => {
  beforeEach(() => {
    auditMock.mockClear();
  });

  it("blocks unauthenticated callers and silent activation without confirmed: true", async () => {
    const { request } = createTestHarness();
    const unauthed = await request("PUT", { workspaceMode: "multi_worker", maxWorkers: 3 }, false);
    expect(unauthed.status).toBe(401);

    const silent = await request("PUT", { workspaceMode: "multi_worker", maxWorkers: 3 });
    expect(silent.status).toBe(400);
    const json = await silent.json();
    expect(json).toMatchObject({ code: "CONFIRMATION_REQUIRED", field: "confirmed" });
  });

  it("blocks low or zero wallet balance with 402 and preserves single mode", async () => {
    const { request, getState } = createTestHarness({
      byokTier: "pro",
      billingStatus: "active",
      balanceMicros: 2_000_000n, // $2.00 < $5.00 minRequiredCredits
    });
    const res = await request("PUT", {
      workspaceMode: "multi_worker",
      maxWorkers: 3,
      confirmed: true,
    });
    expect(res.status).toBe(402);
    expect(await res.json()).toMatchObject({
      code: "INSUFFICIENT_CREDITS",
      field: "walletBalance",
    });
    expect(getState().workspaceMode).toBe("single");
    expect(getState().maxWorkers).toBe(1);
  });

  it("blocks non-entitled standard/free plans with 403", async () => {
    const { request } = createTestHarness({
      byokTier: "standard",
      billingStatus: "free",
      balanceMicros: 20_000_000n,
    });
    const res = await request("PUT", {
      workspaceMode: "multi_worker",
      maxWorkers: 2,
      confirmed: true,
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "PLAN_ENTITLEMENT_REQUIRED", field: "plan" });
  });

  it("blocks invalid maxWorkers bounds (< 2 or > planMaxWorkers) with 400", async () => {
    const { request } = createTestHarness({
      byokTier: "pro", // planMaxWorkers = 5
      billingStatus: "active",
      balanceMicros: 10_000_000n,
    });
    const tooLow = await request("PUT", {
      workspaceMode: "multi_worker",
      maxWorkers: 1,
      confirmed: true,
    });
    expect(tooLow.status).toBe(400);
    expect(await tooLow.json()).toMatchObject({ code: "INVALID_MAX_WORKERS", field: "maxWorkers" });

    const tooHigh = await request("PUT", {
      workspaceMode: "multi_worker",
      maxWorkers: 8,
      confirmed: true,
    });
    expect(tooHigh.status).toBe(400);
    expect(await tooHigh.json()).toMatchObject({
      code: "INVALID_MAX_WORKERS",
      field: "maxWorkers",
    });
  });

  it("persists multi_worker on valid entitlement + wallet + confirmation and reads back on reload", async () => {
    const { request } = createTestHarness({
      byokTier: "pro",
      billingStatus: "active",
      balanceMicros: 15_000_000n, // $15.00 >= $5.00
    });
    const putRes = await request("PUT", {
      workspaceMode: "multi_worker",
      maxWorkers: 4,
      confirmed: true,
    });
    expect(putRes.status).toBe(200);
    expect(await putRes.json()).toMatchObject({ workspaceMode: "multi_worker", maxWorkers: 4 });
    expect(auditMock).toHaveBeenCalledOnce();

    const reloadRes = await request("GET");
    expect(reloadRes.status).toBe(200);
    expect(await reloadRes.json()).toMatchObject({ workspaceMode: "multi_worker", maxWorkers: 4 });

    const resetRes = await request("PUT", {
      workspaceMode: "single",
      maxWorkers: 1,
      confirmed: true,
    });
    expect(resetRes.status).toBe(200);
    expect(await resetRes.json()).toMatchObject({ workspaceMode: "single", maxWorkers: 1 });
  });
});
