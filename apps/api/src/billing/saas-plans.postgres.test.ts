import type { PrismaClient } from "@rakazo/db";
import { createDb } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { syncCustomerPaymentRecords } from "./saas-plans.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres = process.env.VERIFY_DATABASE && databaseUrl ? describe : describe.skip;

describePostgres("syncCustomerPaymentRecords refunds (PostgreSQL)", () => {
  const suffix = `${process.pid}-${Date.now()}`;
  const organizationId = `refund-org-${suffix}`;
  const customerId = `refund-cust-${suffix}`;
  const planId = `refund-pro-${suffix}`;
  let prisma: PrismaClient;
  let close: () => Promise<void>;
  let settings: { saasMode: string } | null = null;
  const now = new Date();
  const expiredAt = new Date(now.getTime() - 40 * 86_400_000);

  beforeAll(async () => {
    const db = createDb(databaseUrl!);
    prisma = db.prisma;
    close = async () => {
      await db.prisma.$disconnect();
      await db.pool.end();
    };
    settings = await prisma.deploymentSettings.findUnique({
      where: { id: "default" },
      select: { saasMode: true },
    });
    await prisma.deploymentSettings.upsert({
      where: { id: "default" },
      create: { id: "default", saasMode: "hosted_only" },
      update: { saasMode: "hosted_only" },
    });
    await prisma.organization.create({
      data: { id: organizationId, name: "Refund fixture", slug: organizationId, createdAt: now },
    });
    await prisma.saasPlan.create({
      data: {
        id: planId,
        name: "Pro",
        kind: "subscription",
        monthlyPriceMinor: 49_900,
        annualPriceMinor: 499_000,
        includedPlatformTokens: 20_000n,
      },
    });
    await prisma.billingAccount.create({
      data: {
        organizationId,
        customerId,
        subscriptionId: `sub_${suffix}`,
        status: "active",
        currentPeriodStartsAt: now,
        currentPeriodEndsAt: new Date(now.getTime() + 20 * 86_400_000),
      },
    });
    await prisma.billingPaymentRecord.createMany({
      data: [
        {
          provider: "razorpay",
          providerPaymentId: `pay_old_${suffix}`,
          organizationId,
          customerId,
          planId,
          kind: "subscription",
          amountMinor: 49_900,
          status: "captured",
          createdAt: expiredAt,
        },
        {
          provider: "razorpay",
          providerPaymentId: `pay_now_${suffix}`,
          organizationId,
          customerId,
          planId,
          kind: "subscription",
          amountMinor: 49_900,
          refundedMinor: 49_900,
          status: "refunded",
          createdAt: now,
        },
      ],
    });
  });

  afterAll(async () => {
    await prisma.billingPaymentRecord.deleteMany({ where: { organizationId } });
    await prisma.organization.delete({ where: { id: organizationId } });
    await prisma.saasPlan.delete({ where: { id: planId } });
    if (settings)
      await prisma.deploymentSettings.update({ where: { id: "default" }, data: settings });
    else await prisma.deploymentSettings.delete({ where: { id: "default" } });
    await close();
  });

  it("cancels the subscription when only an expired earlier payment is still captured", async () => {
    const cancelCustomerSubscriptions = vi.fn().mockResolvedValue(undefined);
    await syncCustomerPaymentRecords(
      prisma,
      {
        describe: () => ({
          id: "razorpay",
          contractVersion: "1",
          adapterVersion: "0.1.0",
          capabilities: { trials: false, portal: false },
        }),
        listCustomerPayments: async () => [
          {
            id: `pay_old_${suffix}`,
            orderId: null,
            invoiceId: null,
            amountMinor: 49_900,
            refundedMinor: 0,
            currency: "inr",
            status: "captured",
            kind: "subscription",
            planId,
            refundId: null,
            createdAt: expiredAt,
          },
          {
            id: `pay_now_${suffix}`,
            orderId: null,
            invoiceId: null,
            amountMinor: 49_900,
            refundedMinor: 49_900,
            currency: "inr",
            status: "refunded",
            kind: "subscription",
            planId,
            refundId: null,
            createdAt: now,
          },
        ],
        cancelCustomerSubscriptions,
      },
      customerId,
      organizationId,
    );
    expect(cancelCustomerSubscriptions).toHaveBeenCalledWith(customerId);
    expect(
      await prisma.billingAccount.findUnique({
        where: { organizationId },
        select: { status: true },
      }),
    ).toEqual({ status: "canceled" });
  });
});
