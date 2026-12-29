import { randomUUID } from "node:crypto";
import { ORPCError } from "@orpc/server";
import type { RealtimeFanout } from "@rakazo/adapter-kit";
import type { AdminPaymentRow, AdminRefundPreview } from "@rakazo/contracts";
import {
  hostedPlanForPayment,
  hostedPlatformTokenUsage,
  isHostedSaas,
  loadHostedPlans,
  publishOrganizationChange,
  recordSecurityEvent,
  runAsSystem,
} from "@rakazo/db";
import type { RouterDeps } from "../router.js";

export async function listAdminPayments(
  deps: Pick<RouterDeps, "prisma">,
  input?: { status?: string; search?: string; limit?: number },
): Promise<AdminPaymentRow[]> {
  const limit = input?.limit ?? 100;
  const statusFilter = input?.status?.trim();
  const search = input?.search?.trim().toLowerCase() ?? "";

  return runAsSystem("list admin payments", async () => {
    const records = await deps.prisma.billingPaymentRecord.findMany({
      take: limit * 2,
      orderBy: { createdAt: "desc" },
      where: {
        ...(statusFilter && statusFilter !== "all" ? { status: statusFilter } : {}),
        ...(search
          ? {
              OR: [
                { providerPaymentId: { contains: search, mode: "insensitive" } },
                { customerId: { contains: search, mode: "insensitive" } },
                {
                  organization: {
                    members: {
                      some: {
                        user: {
                          OR: [
                            { email: { contains: search, mode: "insensitive" } },
                            { name: { contains: search, mode: "insensitive" } },
                          ],
                        },
                      },
                    },
                  },
                },
              ],
            }
          : {}),
      },
      include: {
        organization: {
          select: {
            name: true,
            members: {
              where: { role: { contains: "owner" } },
              take: 1,
              select: { user: { select: { name: true, email: true } } },
            },
          },
        },
      },
    });

    return records.slice(0, limit).map((row) => {
      const owner = row.organization?.members[0]?.user ?? null;
      return {
        id: row.id,
        provider: row.provider,
        providerPaymentId: row.providerPaymentId,
        providerOrderId: row.providerOrderId,
        providerInvoiceId: row.providerInvoiceId,
        organizationId: row.organizationId,
        customerEmail: owner?.email ?? null,
        customerName: owner?.name ?? row.organization?.name ?? null,
        planId: row.planId,
        kind: row.kind,
        amountMinor: row.amountMinor,
        refundedMinor: row.refundedMinor,
        currency: row.currency,
        status: row.status,
        refundId: row.refundId,
        createdAt: row.createdAt.toISOString(),
      };
    });
  });
}

export async function previewAdminRefund(
  deps: Pick<RouterDeps, "prisma">,
  paymentId: string,
): Promise<AdminRefundPreview> {
  return runAsSystem("preview admin refund", async () => {
    const row = await deps.prisma.billingPaymentRecord.findUnique({ where: { id: paymentId } });
    if (!row) throw new ORPCError("NOT_FOUND", { message: "Payment record not found" });

    const refundableMinor = Math.max(0, row.amountMinor - row.refundedMinor);
    const creditAccount = row.organizationId
      ? await deps.prisma.modelCreditAccount.findUnique({
          where: { organizationId: row.organizationId },
          select: { balanceMicros: true },
        })
      : null;
    const currentCreditBalanceCents = Math.max(
      0,
      Math.round(Number(creditAccount?.balanceMicros ?? 0n) / 10_000),
    );
    const creditLot = row.organizationId
      ? await deps.prisma.modelCreditEntry.findUnique({
          where: { source: `purchase:${row.providerPaymentId}` },
          select: { amountMicros: true },
        })
      : null;
    const lotCents = creditLot
      ? Math.max(0, Math.round(Number(creditLot.amountMicros) / 10_000))
      : 0;
    let estimatedTokensRemoved = 0;
    if (row.organizationId && (await isHostedSaas(deps.prisma))) {
      const [usage, plans] = await Promise.all([
        hostedPlatformTokenUsage(deps.prisma, row.organizationId),
        loadHostedPlans(deps.prisma),
      ]);
      const plan = hostedPlanForPayment(row, plans);
      if (plan) {
        const weekLeft = Math.max(
          0,
          usage.weekRemainingTokens ?? usage.remainingTokens - (usage.topUpTokens ?? 0),
        );
        estimatedTokensRemoved =
          row.amountMinor > 0
            ? Math.round((weekLeft * refundableMinor) / row.amountMinor)
            : weekLeft;
      } else {
        estimatedTokensRemoved = Math.max(0, usage.topUpTokens ?? 0);
      }
    }
    return {
      paymentId: row.id,
      provider: row.provider,
      providerPaymentId: row.providerPaymentId,
      currency: row.currency,
      amountMinor: row.amountMinor,
      alreadyRefundedMinor: row.refundedMinor,
      refundableMinor,
      currentCreditBalanceCents,
      estimatedCreditClawbackCents: Math.min(currentCreditBalanceCents, lotCents),
      estimatedTokensRemoved,
    };
  });
}

export async function executeAdminRefund(
  deps: Pick<RouterDeps, "prisma" | "billing"> & { realtime?: RealtimeFanout },
  actor: { userId: string; spaceId: string },
  input: { paymentId: string; amountMinor?: number; reason?: string; clawbackCredits: boolean },
): Promise<{ ok: true; refundId: string; refundedMinor: number; status: string }> {
  if (!deps.billing?.refundPayment) {
    throw new ORPCError("PRECONDITION_FAILED", {
      message: "Billing refunds are not configured on this server",
    });
  }
  const record = await runAsSystem("read payment for refund", async () => {
    const row = await deps.prisma.billingPaymentRecord.findUnique({
      where: { id: input.paymentId },
    });
    if (!row) throw new ORPCError("NOT_FOUND", { message: "Payment record not found" });
    return row;
  });

  const remaining = Math.max(0, record.amountMinor - record.refundedMinor);
  if (remaining <= 0) {
    throw new ORPCError("CONFLICT", { message: "Payment has already been fully refunded" });
  }
  const requestedAmount = input.amountMinor ? Math.min(input.amountMinor, remaining) : remaining;
  const refund = await deps.billing.refundPayment({
    paymentId: record.providerPaymentId,
    amountMinor: requestedAmount,
    reason: input.reason,
    idempotencyKey: `admin_refund:${record.id}:${record.refundedMinor}:${requestedAmount}`,
  });

  const newRefundedMinor = Math.min(record.amountMinor, record.refundedMinor + refund.amountMinor);
  const nextStatus = newRefundedMinor >= record.amountMinor ? "refunded" : "partially_refunded";

  await runAsSystem("record refund and credit clawback", async () => {
    await deps.prisma.billingPaymentRecord.update({
      where: { id: record.id },
      data: {
        refundedMinor: newRefundedMinor,
        refundId: refund.refundId,
        status: nextStatus,
      },
    });

    if (input.clawbackCredits && record.organizationId && remaining > 0) {
      const account = await deps.prisma.modelCreditAccount.findUnique({
        where: { organizationId: record.organizationId },
        select: { balanceMicros: true },
      });
      if (account && account.balanceMicros > 0n) {
        const entry = await deps.prisma.modelCreditEntry.findUnique({
          where: { source: `purchase:${record.providerPaymentId}` },
          select: { amountMicros: true },
        });
        if (entry && entry.amountMicros > 0n) {
          const proportion = BigInt(refund.amountMinor) * 10_000n;
          const total = BigInt(record.amountMinor) * 10_000n;
          const targetDebit = (entry.amountMicros * proportion) / total;
          let debitMicros = account.balanceMicros;
          if (targetDebit < debitMicros) debitMicros = targetDebit;
          if (debitMicros > 0n) {
            await deps.prisma.$transaction(async (tx) => {
              await tx.modelCreditEntry.create({
                data: {
                  organizationId: record.organizationId!,
                  source: `refund_clawback:${refund.refundId}`,
                  amountMicros: -debitMicros,
                },
              });
              await tx.modelCreditAccount.update({
                where: { organizationId: record.organizationId! },
                data: { balanceMicros: { decrement: debitMicros } },
              });
            });
          }
        }
      }
    }

    // amountMicros is the credit wallet's journal, which the clawback entry's trigger already wrote.
    await deps.prisma.billingAuditEvent.create({
      data: {
        source: `admin_refund_audit:${refund.refundId}:${randomUUID()}`,
        kind: "admin_refund_executed",
        organizationId: record.organizationId,
        userId: actor.userId,
        currency: record.currency,
        details: {
          paymentRecordId: record.id,
          providerPaymentId: record.providerPaymentId,
          refundId: refund.refundId,
          refundedMinor: refund.amountMinor,
          reason: input.reason ?? null,
        },
      },
    });
  });

  await recordSecurityEvent({
    type: "deployment.settings.changed",
    userId: actor.userId,
    spaceId: actor.spaceId,
    metadata: {
      action: "admin.refunds.execute",
      paymentRecordId: record.id,
      refundId: refund.refundId,
      refundedMinor: newRefundedMinor,
    },
  });

  if (nextStatus === "refunded" && record.organizationId && deps.billing) {
    const plans = await loadHostedPlans(deps.prisma);
    if (hostedPlanForPayment({ ...record, status: "captured" }, plans)) {
      await deps.billing.cancelOrganizationSubscriptions(record.organizationId, record.customerId);
    }
  }
  if (deps.billing?.sync && record.customerId) await deps.billing.sync(record.customerId);

  if (record.organizationId) {
    await publishOrganizationChange(deps.prisma, deps.realtime, record.organizationId);
  }
  return {
    ok: true,
    refundId: refund.refundId,
    refundedMinor: newRefundedMinor,
    status: nextStatus,
  };
}
