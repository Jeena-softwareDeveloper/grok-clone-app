import { describe, expect, it } from "vitest";
import { resolvePlanCapabilities } from "./organization.js";

describe("resolvePlanCapabilities", () => {
  it("locks Base and unpaid hosted accounts to a single bot and disables org creation", () => {
    expect(
      resolvePlanCapabilities({
        planTier: "base",
        planStatus: "paid",
        saasMode: "hosted_only",
        billingEnabled: true,
      }),
    ).toEqual({
      planTier: "base",
      singleBotOnly: true,
      maxBots: 1,
      canCreateOrganizations: false,
    });

    expect(
      resolvePlanCapabilities({
        planTier: null,
        planStatus: "free",
        saasMode: "hosted_only",
        billingEnabled: true,
      }),
    ).toEqual({
      planTier: null,
      singleBotOnly: true,
      maxBots: 1,
      canCreateOrganizations: false,
    });
  });

  it("unlocks Inbox UI and organization creation on active Pro and Max plans", () => {
    for (const planTier of ["pro", "max"] as const) {
      expect(
        resolvePlanCapabilities({
          planTier,
          planStatus: "paid",
          saasMode: "hosted_only",
          billingEnabled: true,
        }),
      ).toMatchObject({
        planTier,
        singleBotOnly: false,
        canCreateOrganizations: true,
      });
    }
  });

  it("keeps multi-bot and organizations unlocked for admins, BYOK, and non-billing deployments", () => {
    expect(
      resolvePlanCapabilities({
        planTier: "base",
        planStatus: "free",
        saasMode: "hosted_only",
        billingEnabled: true,
        isAdmin: true,
      }),
    ).toMatchObject({ singleBotOnly: false, canCreateOrganizations: true });

    expect(
      resolvePlanCapabilities({
        planTier: "standard",
        planStatus: "free",
        saasMode: "byok",
        billingEnabled: true,
      }),
    ).toMatchObject({ singleBotOnly: false, canCreateOrganizations: true });

    expect(
      resolvePlanCapabilities({
        saasMode: "hosted_only",
        billingEnabled: false,
      }),
    ).toMatchObject({ singleBotOnly: false, canCreateOrganizations: true });
  });
});
