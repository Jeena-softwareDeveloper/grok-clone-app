import { Trans, useLingui } from "@lingui/react/macro";
import {
  Badge,
  buttonVariants,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  SectionHeading,
  Spinner,
} from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { Notice } from "../../components/Notice";
import { useSpaceQueries } from "../../lib/query/query";
import { errorText } from "../../lib/query/user-error";
import { AdminLayout, AdminStatCard } from "./AdminShellPage";
import { useAdminBillingCurrency } from "./billing-currency";
import { formatMinorMoney, formatShortDate } from "./format";

function statusTone(status: string): "default" | "secondary" | "destructive" | "outline" {
  if (status === "paid" || status === "captured") return "default";
  if (status === "suspended" || status === "failed" || status === "past_due") return "destructive";
  return "secondary";
}

export function AdminDashboardPage() {
  const { t } = useLingui();
  const formatCreditCents = useAdminBillingCurrency().creditMoney;
  const queries = useSpaceQueries();
  const { data, isLoading, error } = useQuery(queries.admin.dashboard.summary.queryOptions());

  return (
    <AdminLayout
      title={<Trans>SaaS control center</Trans>}
      actions={
        <Link
          to="/admin/credentials"
          className={buttonVariants({
            variant: "default",
            size: "sm",
            className: "rounded-lg bg-orange-600 text-white hover:bg-orange-700",
          })}
        >
          <Trans>Manage keys</Trans>
        </Link>
      }
    >
      {isLoading ? (
        <div className="flex items-center justify-center py-16">
          <Spinner />
        </div>
      ) : error ? (
        <Notice tone="error">{errorText(error, t`Could not load dashboard metrics.`)}</Notice>
      ) : !data ? null : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={data.saasMode === "hosted_only" ? "default" : "secondary"}>
              {data.saasMode === "hosted_only" ? t`Hosted SaaS mode` : t`Bring your own key`}
            </Badge>
            <Badge variant={data.freeTierEnabled ? "secondary" : "outline"}>
              {data.freeTierEnabled ? t`Free starter tier on` : t`Free starter tier off`}
            </Badge>
            <Badge variant={data.activeBillingProvider ? "secondary" : "outline"}>
              {data.activeBillingProvider
                ? t`Billing: ${data.activeBillingProvider}`
                : t`Billing not connected`}
            </Badge>
            <Badge variant={data.activeAiCredentials > 0 ? "secondary" : "destructive"}>
              {t`${data.activeAiCredentials} AI keys active`}
            </Badge>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <AdminStatCard
              label={t`Total users`}
              value={String(data.totalUsers)}
              sub={t`+${data.newUsersLast7d} in last 7 days`}
            />
            <AdminStatCard
              label={t`Paid organizations`}
              value={String(data.paidCustomers)}
              sub={t`${data.trialingCustomers} trialing, ${data.complimentaryCustomers} complimentary, ${data.freeUsers} unpaid`}
            />
            <AdminStatCard
              label={t`Net revenue`}
              value={formatMinorMoney(data.totalRevenueMinor, data.currency)}
              sub={t`${formatMinorMoney(data.revenueLast30dMinor, data.currency)} last 30d`}
            />
            <AdminStatCard
              label={t`30d AI credit burn`}
              value={formatCreditCents(data.aiSpendLast30dCents)}
              sub={t`${formatCreditCents(data.outstandingCreditCents)} wallet balance`}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <AdminStatCard
              label={t`Refunds (30d)`}
              value={formatMinorMoney(data.refundedLast30dMinor, data.currency)}
            />
            <AdminStatCard
              label={t`Agent runs (24h)`}
              value={String(data.runsLast24h)}
              sub={t`${data.failedRunsLast24h} failed`}
            />
            <AdminStatCard
              label={t`Attention needed`}
              value={String(data.pastDueCustomers + data.suspendedOrganizations)}
              sub={t`${data.pastDueCustomers} past due, ${data.suspendedOrganizations} suspended`}
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <SectionHeading>
                  <Trans>Recent customers</Trans>
                </SectionHeading>
                <Link
                  to="/admin/customers"
                  className={buttonVariants({
                    variant: "text",
                    size: "sm",
                    className: "rounded-lg",
                  })}
                >
                  <Trans>View all</Trans>
                  <ArrowRight className="size-3.5" aria-hidden />
                </Link>
              </div>
              {data.recentCustomers.length === 0 ? (
                <Empty className="rounded-lg border border-slate-200 bg-white py-8">
                  <EmptyHeader>
                    <EmptyTitle>
                      <Trans>No customers yet</Trans>
                    </EmptyTitle>
                    <EmptyDescription>
                      <Trans>New organizations appear here after signup.</Trans>
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white shadow-xs">
                  {data.recentCustomers.map((customer) => (
                    <div
                      key={customer.organizationId}
                      className="flex items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-body-sm font-medium">{customer.name}</p>
                        <p className="truncate text-body-xs text-muted-foreground">
                          {customer.ownerEmail || formatShortDate(customer.createdAt)}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Badge variant="outline">{customer.planLabel}</Badge>
                        <Badge variant={statusTone(customer.status)}>{customer.status}</Badge>
                        <span className="text-body-xs tabular-nums text-muted-foreground">
                          {formatCreditCents(customer.creditBalanceCents)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <SectionHeading>
                  <Trans>Recent payments</Trans>
                </SectionHeading>
                <Link
                  to="/admin/refunds"
                  className={buttonVariants({
                    variant: "text",
                    size: "sm",
                    className: "rounded-lg",
                  })}
                >
                  <Trans>Manage refunds</Trans>
                  <ArrowRight className="size-3.5" aria-hidden />
                </Link>
              </div>
              {data.recentPayments.length === 0 ? (
                <Empty className="rounded-lg border border-slate-200 bg-white py-8">
                  <EmptyHeader>
                    <EmptyTitle>
                      <Trans>No payments recorded</Trans>
                    </EmptyTitle>
                    <EmptyDescription>
                      <Trans>Completed checkout payments appear here.</Trans>
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white shadow-xs">
                  {data.recentPayments.map((payment) => (
                    <div
                      key={payment.id}
                      className="flex items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-body-sm font-medium">
                          {payment.customerEmail ?? payment.id}
                        </p>
                        <p className="text-body-xs text-muted-foreground">
                          {formatShortDate(payment.createdAt)}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="text-body-sm font-medium tabular-nums">
                          {formatMinorMoney(payment.amountMinor, payment.currency)}
                        </span>
                        <Badge variant={statusTone(payment.status)}>{payment.status}</Badge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}
