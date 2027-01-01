import { Trans, useLingui } from "@lingui/react/macro";
import type {
  AdminCustomerFilter,
  AdminCustomerPlanStatus,
  AdminCustomerRow,
  ByokTier,
} from "@rakazo/contracts";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Field,
  FieldLabel,
  Input,
  ListSearchInput,
  OptionSelect,
  SectionHeading,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  ToggleGroup,
  ToggleGroupItem,
  toast,
} from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { Notice } from "../../components/Notice";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { errorText } from "../../lib/query/user-error";
import { AdminLayout, AdminStatCard } from "./AdminShellPage";
import { useAdminBillingCurrency } from "./billing-currency";
import { formatMinorMoney, formatShortDate } from "./format";
import { planGrantEffect } from "./plan-grant-effect";

const FILTERS: readonly AdminCustomerFilter[] = [
  "all",
  "paid",
  "trialing",
  "complimentary",
  "free",
  "past_due",
  "suspended",
];

function badgeForStatus(
  status: AdminCustomerPlanStatus,
): "default" | "secondary" | "destructive" | "outline" {
  if (status === "paid") return "default";
  if (status === "suspended" || status === "past_due") return "destructive";
  if (status === "trialing" || status === "complimentary") return "secondary";
  return "outline";
}

function PlanStatus({
  plan,
  statusLabels,
  tierLabel,
}: {
  plan: Pick<AdminCustomerRow, "planStatus" | "planTier" | "compExpiresAt">;
  statusLabels: Record<AdminCustomerPlanStatus, string>;
  tierLabel: (tier: string) => string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Badge variant={badgeForStatus(plan.planStatus)}>{statusLabels[plan.planStatus]}</Badge>
      {plan.planTier ? (
        <span className="text-body-xs text-muted-foreground">
          {plan.compExpiresAt && plan.planStatus !== "suspended" ? (
            <Trans>
              {tierLabel(plan.planTier)} until {formatShortDate(plan.compExpiresAt)}
            </Trans>
          ) : (
            tierLabel(plan.planTier)
          )}
        </span>
      ) : null}
    </div>
  );
}

export function AdminCustomersPage() {
  const { t } = useLingui();
  const queries = useSpaceQueries();

  const [filter, setFilter] = useState<AdminCustomerFilter>("all");
  const [search, setSearch] = useState("");
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null);

  const [creditDelta, setCreditDelta] = useState("");
  const [creditReason, setCreditReason] = useState("");
  const [grantTier, setGrantTier] = useState<ByokTier>("standard");
  const [grantMonths, setGrantMonths] = useState("1");
  const [suspendReason, setSuspendReason] = useState("");
  const [confirmPlanOpen, setConfirmPlanOpen] = useState(false);
  const [confirmSuspendOpen, setConfirmSuspendOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleteConfirmEmail, setDeleteConfirmEmail] = useState("");
  const deleteConfirmId = useId();

  const summaryQuery = useQuery(queries.admin.dashboard.summary.queryOptions());
  const summary = summaryQuery.data;
  const billing = useAdminBillingCurrency();
  const formatCreditCents = billing.creditMoney;
  const creditDeltaValue = creditDelta;

  const {
    data: customers,
    isLoading,
    error,
  } = useQuery(
    queries.admin.customers.list.queryOptions({
      input: { filter, search: search || undefined, limit: 100 },
    }),
  );

  const visibleRuns = (customers ?? []).reduce((acc, row) => acc + row.runsLast30d, 0);
  const visibleWalletCents = (customers ?? []).reduce(
    (acc, row) => acc + row.creditBalanceCents,
    0,
  );
  const visibleSpentCents = (customers ?? []).reduce((acc, row) => acc + row.totalSpent30dCents, 0);

  const detailQuery = useQuery({
    ...queries.admin.customers.get.queryOptions({
      input: { organizationId: selectedOrgId ?? "" },
    }),
    enabled: Boolean(selectedOrgId),
  });

  // Opening another customer starts the tier picker on the plan they have now.
  useEffect(() => {
    if (!selectedOrgId || detailQuery.data?.organizationId !== selectedOrgId) return;
    const tier = detailQuery.data.planTier;
    setGrantTier(
      tier === "standard" || tier === "pro" || tier === "max" || tier === "ultra"
        ? tier
        : "standard",
    );
    setGrantMonths("1");
  }, [selectedOrgId, detailQuery.data?.organizationId, detailQuery.data?.planTier]);

  // Every filter's list, the open customer and the summary cards all read the changed customer.
  const stale = [
    queries.admin.customers.list.key(),
    queries.admin.customers.get.key(),
    queries.admin.dashboard.summary.key(),
  ];

  const adjustSave = useSave<void>({
    stale,
    save: async (_input, rpc) => {
      if (!selectedOrgId) return;
      const tokens = Number(creditDeltaValue);
      if (!creditDeltaValue.trim() || !Number.isFinite(tokens) || tokens === 0) {
        throw new Error(t`Enter a non-zero token adjustment.`);
      }
      const remaining = detailQuery.data?.tokenUsage?.remainingTokens;
      if (tokens < 0 && remaining !== undefined && -tokens > remaining) {
        throw new Error(t`Deduction is more than the current token balance.`);
      }
      await rpc.admin.customers.adjustCredits({
        organizationId: selectedOrgId,
        deltaTokens: tokens,
        reason: creditReason.trim() || "Admin adjustment",
      });
    },
    failed: t`Could not adjust tokens.`,
    onSaved: () => {
      toast.success(t`Tokens updated`);
      setCreditDelta("");
      setCreditReason("");
    },
  });

  const planSave = useSave<void>({
    stale,
    save: async (_input, rpc) => {
      if (!selectedOrgId) return;
      const freeMonths = Math.round(Number(grantMonths));
      if (!Number.isFinite(freeMonths) || freeMonths < 1) {
        throw new Error(t`Enter at least one month of access.`);
      }
      await rpc.admin.customers.setPlan({
        organizationId: selectedOrgId,
        tier: grantTier,
        freeMonths,
        bonusCreditCents: 0,
      });
    },
    failed: t`Could not update plan.`,
    onSaved: () => {
      setConfirmPlanOpen(false);
      toast.success(t`Plan updated`);
    },
  });

  const syncSave = useSave<void, boolean>({
    stale,
    save: async (_input, rpc) => {
      if (!selectedOrgId) return false;
      const { synced } = await rpc.admin.customers.syncBilling({ organizationId: selectedOrgId });
      return synced;
    },
    failed: t`Could not sync billing.`,
    onSaved: (synced) =>
      synced ? toast.success(t`Billing synced`) : toast.success(t`No paid subscription to sync`),
  });

  const deleteSave = useSave<void>({
    stale,
    save: async (_input, rpc) => {
      if (!selectedOrgId) return;
      await rpc.admin.customers.delete({
        organizationId: selectedOrgId,
        confirmEmail: deleteConfirmEmail,
      });
    },
    failed: t`Could not delete customer.`,
    onSaved: () => {
      setConfirmDeleteOpen(false);
      setDeleteConfirmEmail("");
      setSelectedOrgId(null);
      toast.success(t`Customer deleted`);
    },
  });

  const suspendSave = useSave<{ suspended: boolean }>({
    stale,
    save: async (input, rpc) => {
      if (!selectedOrgId) return;
      await rpc.admin.customers.setSuspended({
        organizationId: selectedOrgId,
        suspended: input.suspended,
        reason: suspendReason.trim() || undefined,
      });
    },
    failed: t`Could not update account status.`,
    onSaved: (_saved, input) => {
      setConfirmSuspendOpen(false);
      setSuspendReason("");
      toast.success(input.suspended ? t`Organization suspended` : t`Organization restored`);
    },
  });

  const statusLabels: Record<AdminCustomerPlanStatus, string> = {
    paid: t`Paid`,
    trialing: t`Trialing`,
    complimentary: t`Complimentary`,
    free: t`Free`,
    past_due: t`Past due`,
    canceled: t`Canceled`,
    suspended: t`Suspended`,
  };
  const filterLabels: Record<AdminCustomerFilter, string> = {
    all: t`All`,
    paid: statusLabels.paid,
    trialing: statusLabels.trialing,
    complimentary: statusLabels.complimentary,
    free: statusLabels.free,
    past_due: statusLabels.past_due,
    suspended: statusLabels.suspended,
  };
  const tierLabels: Record<string, string> = {
    credits: t`Credits`,
    standard: t`Standard`,
    pro: t`Pro`,
    max: t`Max`,
    ultra: t`Ultra`,
  };
  const tierLabel = (tier: string) => tierLabels[tier] ?? tier;
  const planEffect = planGrantEffect(detailQuery.data, grantTier, grantMonths);
  const tokenCount = (value: number | undefined) =>
    value === undefined ? "—" : Math.round(value).toLocaleString();

  return (
    <AdminLayout
      scrollPage={false}
      title={<Trans>Customers</Trans>}
      actions={
        <div className="flex w-full flex-wrap items-center justify-end gap-2.5 sm:w-auto">
          <ToggleGroup
            variant="segmented"
            spacing={1}
            size="sm"
            className="flex flex-wrap rounded-lg bg-slate-100 p-0.5"
            value={[filter]}
            onValueChange={(next) => {
              const first = next[0] as AdminCustomerFilter | undefined;
              if (first) setFilter(first);
            }}
          >
            {FILTERS.map((key) => (
              <ToggleGroupItem key={key} value={key} className="rounded-lg">
                {filterLabels[key]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          <div className="w-full sm:w-64">
            <ListSearchInput
              query={search}
              setQuery={setSearch}
              label={t`Search customers`}
              placeholder={t`Search name or email`}
            />
          </div>
        </div>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <div className="grid shrink-0 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <AdminStatCard
            label={t`Total customers`}
            value={String(summary?.totalUsers ?? customers?.length ?? 0)}
            sub={
              summary
                ? t`+${summary.newUsersLast7d} in last 7 days`
                : t`${customers?.length ?? 0} showing`
            }
          />
          <AdminStatCard
            label={t`Active plans`}
            value={
              summary
                ? String(
                    summary.paidCustomers +
                      summary.trialingCustomers +
                      summary.complimentaryCustomers,
                  )
                : "—"
            }
            sub={
              summary
                ? t`${summary.paidCustomers} paid, ${summary.trialingCustomers} trialing, ${summary.complimentaryCustomers} complimentary`
                : t`${filterLabels[filter]} view`
            }
          />
          <AdminStatCard
            label={t`Total revenue`}
            value={summary ? formatMinorMoney(summary.totalRevenueMinor, summary.currency) : "—"}
            sub={
              summary
                ? t`${formatCreditCents(summary.outstandingCreditCents)} in AI credits`
                : t`${formatCreditCents(visibleWalletCents)} in AI credits`
            }
          />
          <AdminStatCard
            label={t`30d AI spend & runs`}
            value={formatCreditCents(summary?.aiSpendLast30dCents ?? visibleSpentCents)}
            sub={t`${visibleRuns} runs across ${customers?.length ?? 0} customers`}
          />
        </div>

        {isLoading ? (
          <div className="flex justify-center py-12">
            <Spinner />
          </div>
        ) : error ? (
          <Notice tone="error">{errorText(error, t`Could not load customers.`)}</Notice>
        ) : !customers || customers.length === 0 ? (
          <Empty className="rounded-lg border border-slate-200 bg-white py-12">
            <EmptyHeader>
              <EmptyTitle>
                <Trans>No matching customers</Trans>
              </EmptyTitle>
              <EmptyDescription>
                <Trans>Try another filter or search query.</Trans>
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs [&_[data-slot=table-container]]:min-h-0 [&_[data-slot=table-container]]:flex-1 [&_[data-slot=table-container]]:overflow-auto">
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-slate-100">
                <TableRow className="border-b border-slate-200 bg-slate-100/90 hover:bg-slate-100/90">
                  <TableHead className="text-label font-semibold tracking-wider text-slate-600 uppercase">
                    <Trans>Name</Trans>
                  </TableHead>
                  <TableHead className="text-label font-semibold tracking-wider text-slate-600 uppercase">
                    <Trans>Email</Trans>
                  </TableHead>
                  <TableHead className="text-label font-semibold tracking-wider text-slate-600 uppercase">
                    <Trans>Status</Trans>
                  </TableHead>
                  <TableHead className="text-label font-semibold tracking-wider text-slate-600 uppercase">
                    <Trans>Total paid</Trans>
                  </TableHead>
                  <TableHead className="text-label font-semibold tracking-wider text-slate-600 uppercase">
                    <Trans>Tokens</Trans>
                  </TableHead>
                  <TableHead className="text-label font-semibold tracking-wider text-slate-600 uppercase">
                    <Trans>Tokens used</Trans>
                  </TableHead>
                  <TableHead className="text-label font-semibold tracking-wider text-slate-600 uppercase">
                    <Trans>Tokens left</Trans>
                  </TableHead>
                  <TableHead className="text-label font-semibold tracking-wider text-slate-600 uppercase">
                    <Trans>Ends</Trans>
                  </TableHead>
                  <TableHead className="text-right text-label font-semibold tracking-wider text-slate-600 uppercase">
                    <Trans>Actions</Trans>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {customers.map((row) => (
                  <TableRow key={row.organizationId}>
                    <TableCell className="font-medium">
                      {row.ownerName || row.organizationName}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{row.ownerEmail || "—"}</TableCell>
                    <TableCell>
                      <PlanStatus plan={row} statusLabels={statusLabels} tierLabel={tierLabel} />
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {formatMinorMoney(row.totalPaidMinor, row.paymentCurrency)}
                    </TableCell>
                    <TableCell className="tabular-nums">{tokenCount(row.grantedTokens)}</TableCell>
                    <TableCell className="tabular-nums">{tokenCount(row.usedTokens)}</TableCell>
                    <TableCell className="font-medium tabular-nums">
                      {tokenCount(row.remainingTokens)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {row.planEndsAt ? formatShortDate(row.planEndsAt) : "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="secondary"
                        size="sm"
                        className="rounded-lg"
                        onClick={() => setSelectedOrgId(row.organizationId)}
                      >
                        <Trans>Manage</Trans>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      <Dialog
        open={Boolean(selectedOrgId)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedOrgId(null);
            setConfirmDeleteOpen(false);
            setDeleteConfirmEmail("");
          }
        }}
      >
        <DialogContent
          data-theme="light"
          className="max-h-[90dvh] overflow-y-auto rounded-lg sm:max-w-2xl"
        >
          <DialogHeader>
            <DialogTitle>
              {detailQuery.data?.ownerName || detailQuery.data?.organizationName || (
                <Trans>Customer details</Trans>
              )}
            </DialogTitle>
          </DialogHeader>

          {detailQuery.isLoading ? (
            <div className="flex justify-center py-8">
              <Spinner />
            </div>
          ) : detailQuery.error ? (
            <Notice tone="error">
              {errorText(detailQuery.error, t`Could not load customer.`)}
            </Notice>
          ) : detailQuery.data ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <div className="min-w-0 space-y-0.5">
                  <p className="truncate text-body-sm font-semibold text-slate-900">
                    {detailQuery.data.ownerEmail}
                  </p>
                  <p className="text-body-xs text-slate-500">
                    <Trans>
                      Joined {formatShortDate(detailQuery.data.createdAt)},{" "}
                      {detailQuery.data.botsCount} bots
                    </Trans>
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <PlanStatus
                    plan={detailQuery.data}
                    statusLabels={statusLabels}
                    tierLabel={tierLabel}
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    className="rounded-lg"
                    disabled={syncSave.pending}
                    onClick={() => syncSave.run()}
                  >
                    <Trans>Sync billing</Trans>
                  </Button>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col justify-between gap-4 rounded-lg border border-slate-200 bg-white p-4">
                  <div className="space-y-3">
                    <div>
                      <SectionHeading>
                        <Trans>Adjust tokens</Trans>
                      </SectionHeading>
                      <p className="mt-1 text-body-sm font-medium text-slate-900">
                        {detailQuery.data.tokenUsage ? (
                          <Trans>
                            Balance:{" "}
                            {Math.round(
                              detailQuery.data.tokenUsage.remainingTokens,
                            ).toLocaleString()}{" "}
                            tokens
                          </Trans>
                        ) : (
                          <Trans>
                            Current balance:{" "}
                            {formatCreditCents(detailQuery.data.creditBalanceCents)}
                          </Trans>
                        )}
                      </p>
                      {detailQuery.data.tokenUsage ? (
                        <p className="text-body-xs text-slate-500">
                          <Trans>
                            {Math.round(detailQuery.data.tokenUsage.grantedTokens).toLocaleString()}{" "}
                            granted,{" "}
                            {Math.round(detailQuery.data.tokenUsage.usedTokens).toLocaleString()}{" "}
                            used
                          </Trans>
                        </p>
                      ) : null}
                    </div>
                    <Field>
                      <FieldLabel htmlFor="admin-credit-delta">
                        <Trans>Tokens (use negative to deduct)</Trans>
                      </FieldLabel>
                      <Input
                        id="admin-credit-delta"
                        size="sm"
                        type="number"
                        step="1"
                        value={creditDeltaValue}
                        onChange={(e) => setCreditDelta(e.target.value)}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="admin-credit-reason">
                        <Trans>Reason</Trans>
                      </FieldLabel>
                      <Input
                        id="admin-credit-reason"
                        size="sm"
                        value={creditReason}
                        onChange={(e) => setCreditReason(e.target.value)}
                        placeholder={t`Support grant or manual correction`}
                      />
                    </Field>
                  </div>
                  <div className="flex justify-end pt-1">
                    <Button
                      size="sm"
                      className="w-full rounded-lg bg-orange-600 text-white hover:bg-orange-700"
                      disabled={adjustSave.pending}
                      onClick={() => adjustSave.run()}
                    >
                      <Trans>Apply token adjustment</Trans>
                    </Button>
                  </div>
                </div>

                <div className="flex flex-col justify-between gap-4 rounded-lg border border-slate-200 bg-white p-4">
                  <div className="space-y-3">
                    <SectionHeading>
                      <Trans>Plan access & status</Trans>
                    </SectionHeading>
                    <Field>
                      <FieldLabel htmlFor="admin-grant-tier">
                        <Trans>Tier</Trans>
                      </FieldLabel>
                      <OptionSelect
                        id="admin-grant-tier"
                        size="sm"
                        value={grantTier}
                        onValueChange={(v) => setGrantTier(v as ByokTier)}
                        options={[
                          { value: "standard", label: t`Standard` },
                          { value: "pro", label: t`Pro` },
                          { value: "max", label: t`Max` },
                          { value: "ultra", label: t`Ultra` },
                        ]}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="admin-grant-months">
                        <Trans>Comp access months</Trans>
                      </FieldLabel>
                      <Input
                        id="admin-grant-months"
                        size="sm"
                        type="number"
                        min={1}
                        max={120}
                        value={grantMonths}
                        onChange={(e) => setGrantMonths(e.target.value)}
                      />
                    </Field>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {detailQuery.data.suspendedAt ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="rounded-lg"
                        disabled={suspendSave.pending}
                        onClick={() => suspendSave.run({ suspended: false })}
                      >
                        <Trans>Restore account</Trans>
                      </Button>
                    ) : (
                      <Button
                        variant="destructive-secondary"
                        size="sm"
                        className="rounded-lg"
                        disabled={suspendSave.pending}
                        onClick={() => setConfirmSuspendOpen(true)}
                      >
                        <Trans>Suspend</Trans>
                      </Button>
                    )}
                    <Button
                      size="sm"
                      className="rounded-lg bg-orange-600 text-white hover:bg-orange-700"
                      disabled={planSave.pending || !planEffect}
                      onClick={() => setConfirmPlanOpen(true)}
                    >
                      <Trans>Save plan</Trans>
                    </Button>
                  </div>
                </div>
              </div>

              {detailQuery.data.tokenUsage ? (
                <div className="space-y-2">
                  <SectionHeading>
                    <Trans>Platform tokens</Trans>
                  </SectionHeading>
                  <dl className="grid gap-2 sm:grid-cols-3">
                    {[
                      [
                        t`Paid`,
                        formatMinorMoney(
                          detailQuery.data.tokenUsage.paidMinor,
                          detailQuery.data.paymentCurrency,
                        ),
                      ],
                      [
                        t`Granted tokens`,
                        Math.round(detailQuery.data.tokenUsage.grantedTokens).toLocaleString(),
                      ],
                      [
                        t`Used tokens`,
                        Math.round(detailQuery.data.tokenUsage.usedTokens).toLocaleString(),
                      ],
                      [
                        t`Remaining tokens`,
                        Math.round(detailQuery.data.tokenUsage.remainingTokens).toLocaleString(),
                      ],
                      ...(["llm", "computer", "voice", "media", "integrations"] as const).map(
                        (service) => {
                          const usage = detailQuery.data!.tokenUsage!;
                          const labels = {
                            llm: t`LLM cost`,
                            computer: t`Cloud computer cost`,
                            voice: t`Voice cost`,
                            media: t`Image and video cost`,
                            integrations: t`Integration cost`,
                          };
                          const currency = usage.currency ?? billing.currency;
                          const minor =
                            usage.serviceCostMinor?.[service] ??
                            Math.round(
                              (usage.serviceCostUsd[service] ?? 0) * 100 * billing.exchangeRate,
                            );
                          return [labels[service], formatMinorMoney(minor, currency)];
                        },
                      ),
                      ...(detailQuery.data.tokenUsage.platformFeeMinor
                        ? [
                            [
                              t`Platform fee`,
                              formatMinorMoney(
                                detailQuery.data.tokenUsage.platformFeeMinor,
                                detailQuery.data.tokenUsage.currency ?? billing.currency,
                              ),
                            ],
                          ]
                        : []),
                    ].map(([label, value]) => (
                      <div key={label} className="rounded-lg border px-3 py-2">
                        <dt className="text-body-xs text-muted-foreground">{label}</dt>
                        <dd className="font-medium tabular-nums">{value}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ) : null}

              {detailQuery.data.payments.length > 0 ? (
                <div className="space-y-2">
                  <SectionHeading>
                    <Trans>Payments</Trans>
                  </SectionHeading>
                  <div className="divide-y divide-border rounded-lg border">
                    {detailQuery.data.payments.map((pay) => (
                      <div
                        key={pay.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-body-xs"
                      >
                        <span className="truncate font-mono">{pay.providerPaymentId}</span>
                        <div className="flex items-center gap-2">
                          <span className="tabular-nums font-medium">
                            {formatMinorMoney(pay.amountMinor, pay.currency)}
                          </span>
                          <Badge variant="outline">{pay.status}</Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {detailQuery.data.ownerEmail ? (
                <div className="flex justify-start border-t border-slate-200 pt-4">
                  <Button
                    variant="destructive-secondary"
                    size="sm"
                    className="rounded-lg"
                    disabled={deleteSave.pending}
                    onClick={() => setConfirmDeleteOpen(true)}
                  >
                    <Trash2 />
                    <Trans>Delete customer</Trans>
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {planEffect && detailQuery.data ? (
        <ConfirmDialog
          open={confirmPlanOpen}
          onCancel={() => setConfirmPlanOpen(false)}
          title={
            <Trans>
              Give {detailQuery.data.ownerName || detailQuery.data.organizationName}{" "}
              {tierLabel(grantTier)}?
            </Trans>
          }
          description={
            planEffect.kind === "raises" ? (
              <Trans>
                They keep paying for {tierLabel(planEffect.paidTier)}. {tierLabel(grantTier)} limits
                start now and last until {formatShortDate(planEffect.endsAt)}, then their paid
                plan's limits return. Nothing is charged and their payment plan does not change.
              </Trans>
            ) : planEffect.kind === "covered" ? (
              <Trans>
                Their paid {tierLabel(planEffect.paidTier)} plan stays ahead of this grant, so their
                limits do not change. The grant is still saved until{" "}
                {formatShortDate(planEffect.endsAt)}.
              </Trans>
            ) : planEffect.kind === "extends" ? (
              detailQuery.data.planStatus === "paid" ||
              detailQuery.data.planStatus === "trialing" ? (
                <Trans>
                  {tierLabel(grantTier)} limits last until {formatShortDate(planEffect.endsAt)},
                  then their paid plan's limits return. Nothing is charged and their payment plan
                  does not change.
                </Trans>
              ) : (
                <Trans>
                  {tierLabel(grantTier)} access lasts until {formatShortDate(planEffect.endsAt)}.
                  Nothing is charged.
                </Trans>
              )
            ) : (
              <Trans>
                {tierLabel(grantTier)} access starts now and lasts until{" "}
                {formatShortDate(planEffect.endsAt)}. Nothing is charged.
              </Trans>
            )
          }
          confirmLabel={<Trans>Save plan</Trans>}
          variant="default"
          busy={planSave.pending}
          onConfirm={() => planSave.run()}
        />
      ) : null}

      <ConfirmDialog
        open={confirmSuspendOpen}
        onCancel={() => setConfirmSuspendOpen(false)}
        title={<Trans>Suspend organization?</Trans>}
        description={
          <Trans>
            Suspended accounts cannot run AI tasks until restored. Billing records remain intact.
          </Trans>
        }
        confirmLabel={<Trans>Suspend account</Trans>}
        busy={suspendSave.pending}
        onConfirm={() => suspendSave.run({ suspended: true })}
      >
        <Field>
          <FieldLabel htmlFor="admin-suspend-reason">
            <Trans>Reason (optional)</Trans>
          </FieldLabel>
          <Input
            id="admin-suspend-reason"
            size="sm"
            value={suspendReason}
            onChange={(e) => setSuspendReason(e.target.value)}
            placeholder={t`Abuse or unpaid balance`}
          />
        </Field>
      </ConfirmDialog>

      {confirmDeleteOpen && detailQuery.data?.ownerEmail ? (
        <ConfirmDialog
          onCancel={() => {
            setConfirmDeleteOpen(false);
            setDeleteConfirmEmail("");
          }}
          title={<Trans>Delete this customer?</Trans>}
          description={
            <Trans>
              This permanently deletes their account, bots, chats, files, connected apps, and
              billing records. This cannot be undone.
            </Trans>
          }
          confirmLabel={
            deleteSave.pending ? <Trans>Deleting…</Trans> : <Trans>Delete customer</Trans>
          }
          busy={deleteSave.pending}
          confirmDisabled={
            deleteConfirmEmail.trim().toLowerCase() !== detailQuery.data.ownerEmail.toLowerCase()
          }
          onConfirm={() => deleteSave.run()}
        >
          <Field>
            <FieldLabel htmlFor={deleteConfirmId} className="break-words">
              {t`Type ${detailQuery.data.ownerEmail} to confirm`}
            </FieldLabel>
            <Input
              id={deleteConfirmId}
              size="sm"
              value={deleteConfirmEmail}
              disabled={deleteSave.pending}
              autoComplete="off"
              onChange={(event) => setDeleteConfirmEmail(event.target.value)}
            />
          </Field>
        </ConfirmDialog>
      ) : null}
    </AdminLayout>
  );
}
