import { ClientError } from "@rakazo/core";
import type { Prisma, PrismaClient } from "@rakazo/db";
import {
  assertNoOwnedOrganizationWithMembers,
  clearAccountIdentity,
  fullMembershipOrganizationIds,
  ownedBillingAccounts,
  personalOrganizationIds,
  recordAuditEvent,
  recordSecurityEvent,
  runAsSystem,
} from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";
import type { BillingService } from "../billing/billing.js";

type OperatorAccountDeletion = {
  prisma: PrismaClient;
  billing?: Pick<BillingService, "cancelForDeletedUser">;
  beforeDeleteUser(userId: string): Promise<void>;
  afterDeleteUser(userId: string): Promise<void>;
  revokeDevices(userId: string): Promise<void>;
};

/** Payment rows keep no foreign key to the user, and deleting the organization only clears it. */
async function deleteCustomerPaymentRecords(tx: Prisma.TransactionClient, userId: string) {
  const organizationIds = await personalOrganizationIds(tx, userId);
  const accounts = organizationIds.length
    ? await tx.billingAccount.findMany({
        where: { organizationId: { in: organizationIds } },
        select: { customerId: true },
      })
    : [];
  const customerIds = accounts.map((account) => account.customerId);
  await tx.billingPaymentRecord.deleteMany({
    where: {
      OR: [
        { userId },
        ...(organizationIds.length ? [{ organizationId: { in: organizationIds } }] : []),
        ...(customerIds.length ? [{ customerId: { in: customerIds } }] : []),
      ],
    },
  });
}

/**
 * Operator deletion uses the same teardown as the account holder deleting themselves, then
 * removes the user, their personal organizations, and the payment rows those leave behind.
 */
export async function deleteOperatorAccount(
  deps: OperatorAccountDeletion,
  userId: string,
): Promise<void> {
  await runAsSystem("delete an account as the operator", async () => {
    await assertNoOwnedOrganizationWithMembers(deps.prisma, userId);
    if (!deps.billing) {
      const departing = new Set(await personalOrganizationIds(deps.prisma, userId));
      const billing = await ownedBillingAccounts(deps.prisma, userId);
      if (billing.some(({ organizationId }) => departing.has(organizationId)))
        throw new ClientError(
          "CONFLICT",
          "Configure billing before deleting an account with billing records",
        );
    }

    const organizationIds = await fullMembershipOrganizationIds(deps.prisma, userId);
    await recordSecurityEvent({
      type: "auth.account.delete_requested",
      userId,
      metadata: { by: "operator" },
    });
    await deps.beforeDeleteUser(userId);
    await bestEffort("account deletion device revocation", deps.revokeDevices(userId));
    // The user row cascades to authentication accounts and sessions in the same transaction.
    const deleted = await deps.prisma.$transaction(async (tx) => {
      await deleteCustomerPaymentRecords(tx, userId);
      await clearAccountIdentity(tx, userId);
      return tx.user.deleteMany({ where: { id: userId } });
    });
    if (!deleted.count) return;
    await recordSecurityEvent({
      type: "auth.account.deleted",
      userId,
      metadata: { by: "operator" },
    });
    // The user row took the memberships with it, so address the completion to their
    // organizations explicitly. Guests' account activity stays out of their hosts' logs.
    await Promise.all(
      organizationIds.map((organizationId) =>
        recordAuditEvent({
          action: "auth.account.deleted",
          actor: { type: "system", label: "operator" },
          organizationId,
          target: { type: "user", id: userId },
        }),
      ),
    );
    await deps.afterDeleteUser(userId);
  });
}
