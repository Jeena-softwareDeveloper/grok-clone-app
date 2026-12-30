import type {
  BillingProvider,
  JobPublisher,
  MediaGenerationProvider,
  PartnerProgram,
  ProductAnalytics,
  RealtimeFanout,
  SandboxProvider,
} from "@rakazo/adapter-kit";
import {
  GooglePlayPurchases,
  playBillingConfigFromEnv,
  resolveDeploymentModel,
} from "@rakazo/adapters";
import type { PrismaClient } from "@rakazo/db";
import { lifecycleEmailScheduler } from "../email/lifecycle-email.js";
import type { AppEnv } from "../env.js";
import type { BillingService } from "./billing.js";
import { createBillingService } from "./billing.js";

export async function setupDeploymentBilling(input: {
  prisma: PrismaClient;
  billingProvider: BillingProvider | undefined;
  sandbox: SandboxProvider | undefined;
  mediaGeneration: MediaGenerationProvider | undefined;
  realtime: RealtimeFanout;
  env: Pick<
    AppEnv,
    "webOrigin" | "authUrl" | "authSecret" | "playServiceAccountJson" | "playPackageName"
  >;
  analytics: ProductAnalytics | undefined;
  partnerProgram: PartnerProgram | undefined;
  lifecycleEmailKinds: Parameters<typeof lifecycleEmailScheduler>[0]["kinds"];
  jobs: JobPublisher;
}): Promise<BillingService | undefined> {
  const {
    prisma,
    billingProvider,
    sandbox,
    mediaGeneration,
    realtime,
    env,
    analytics,
    partnerProgram,
    lifecycleEmailKinds,
    jobs,
  } = input;

  const playConfig = playBillingConfigFromEnv(env);
  const billing = billingProvider
    ? createBillingService({
        prisma,
        provider: billingProvider,
        sandbox,
        mediaGeneration,
        realtime,
        webOrigin: env.webOrigin,
        playPurchases: playConfig ? new GooglePlayPurchases(playConfig) : undefined,
        managedModelsAvailable: resolveDeploymentModel().configured,
        analytics,
        partnerProgram,
        scheduleLifecycleEmail:
          lifecycleEmailKinds.length > 0
            ? lifecycleEmailScheduler({
                kinds: lifecycleEmailKinds,
                prisma,
                jobs,
                webOrigin: env.webOrigin,
                origin: env.authUrl,
                secret: env.authSecret,
              })
            : undefined,
      })
    : undefined;

  const modelCreditsEnabled = billing?.modelCreditsEnabled ?? false;
  await prisma.deploymentSettings.upsert({
    where: { id: "default" },
    create: { id: "default", modelCreditsEnabled },
    update: { modelCreditsEnabled },
  });
  return billing;
}
