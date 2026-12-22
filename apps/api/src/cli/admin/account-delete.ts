import {
  configuredMessaging,
  createAgentHomeStore,
  createArtifactStore,
  createMeetingServices,
  createPushDelivery,
  createRunSandbox,
  GraphileJobPublisher,
  machineCleanupRecords,
  PostgresRealtimeFanout,
  RemoteDiskAgentHomeStore,
  RunJobPublisher,
  RunStarter,
  SpaceMemoryProviderResolver,
  UserDevices,
  userDeviceForwardSecret,
} from "@rakazo/adapters";
import { assertNoOwnedOrganizationWithMembers, createThreadEvents } from "@rakazo/db";
import { deleteOperatorAccount } from "../../account/operator-account-deletion.js";
import { accountDeletionHooks } from "../../auth/session-hooks.js";
import { revokeUserDevices } from "../../auth/user-devices.js";
import { createBillingService } from "../../billing/billing.js";
import { adminEmail, findAdminAccount } from "./account-target.js";
import type { AdminCommand, AdminContext } from "./admin-command.js";
import { AdminCommandError } from "./admin-command.js";
import { adminBillingProvider } from "./billing-provider.js";

export const accountDeleteCommand: AdminCommand = {
  path: ["account", "delete"],
  usage: "<email> [--confirm]",
  flags: ["confirm"],
  parse: ([address, ...extra], flags) => {
    const email = adminEmail(address);
    if (!email || extra.length) return null;
    return async (context) => {
      const user = await findAdminAccount(context.prisma, email);
      await assertNoOwnedOrganizationWithMembers(context.prisma, user.id);
      if (!flags.confirm)
        return {
          text: `Add --confirm to permanently delete the account for ${user.email} (${user.id}).`,
          json: { userId: user.id, deleted: false },
        };
      await deleteAccount(context, user.id);
      return { text: "Account deleted.", json: { userId: user.id, deleted: true } };
    };
  },
};

async function deleteAccount(
  { env, pool, prisma, secrets, useJobs }: AdminContext,
  userId: string,
) {
  if (env.wakeupDriver === "memory")
    throw new AdminCommandError("Account deletion from the CLI requires the database job runner");
  const provider = adminBillingProvider(env);
  const realtime = new PostgresRealtimeFanout({
    connectionString: env.realtimeDatabaseUrl,
    publisher: pool,
  });
  const starter = new RunStarter(realtime);
  const jobs = new RunJobPublisher(prisma, new GraphileJobPublisher(pool, prisma), starter);
  useJobs?.(jobs);
  try {
    const home = createAgentHomeStore(env.dataDir, prisma, process.env, env.workspaceSaveLimits);
    const sandbox = await createRunSandbox(env.sandboxProvider, {
      ...env.sandboxOptions,
      supervisorUrl: env.sandboxSupervisorUrl,
      supervisorToken: env.sandboxSupervisorToken,
      dataDir: env.dataDir,
      prisma,
      secrets,
      unreferencedMachines: machineCleanupRecords(jobs),
      remoteDiskHome: home instanceof RemoteDiskAgentHomeStore ? home : undefined,
    });
    const events = createThreadEvents(prisma, realtime);
    const { installations: messagingInstallations } = configuredMessaging({
      prisma,
      secrets,
      jobs,
      env,
      deploymentModelConfigured: env.deploymentModelConfigured,
      openSignup: env.messagingOpenSignup,
      pollInboundMessages: false,
    });
    const { meetings, calendar: meetingCalendar } = await createMeetingServices({
      prisma,
      jobs,
      events,
      webOrigin: env.webOrigin,
    });
    const { pushTokens, workActivities } = await createPushDelivery({
      prisma,
      jobs,
      encryptionKey: env.encryptionKey,
      expoAccessToken: env.expoAccessToken,
      apnsVoip: env.apnsVoip,
    });
    const billing =
      provider && createBillingService({ prisma, provider, realtime, webOrigin: env.webOrigin });
    const hooks = accountDeletionHooks({
      events,
      billing,
      pushTokens,
      workActivities,
      spaceDeletion: {
        prisma,
        sandbox,
        jobs,
        dataDir: env.dataDir,
        home,
        artifacts: createArtifactStore(env.dataDir, prisma),
        memoryProviders: new SpaceMemoryProviderResolver(prisma, secrets),
        messagingInstallations,
        meetings,
        meetingCalendar,
        secrets,
      },
    });
    await deleteOperatorAccount(
      {
        prisma,
        billing,
        beforeDeleteUser: hooks.beforeDeleteUser,
        afterDeleteUser: hooks.afterDeleteUser,
        revokeDevices: (id) =>
          revokeUserDevices(
            {
              prisma,
              devices: new UserDevices({
                prisma,
                forwardSecret: userDeviceForwardSecret(env.encryptionKey),
              }),
            },
            id,
          ),
      },
      userId,
    );
  } finally {
    await starter.stop();
    await jobs.close();
    await realtime.close();
  }
}
