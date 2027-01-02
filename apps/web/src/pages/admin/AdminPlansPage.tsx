import { Trans, useLingui } from "@lingui/react/macro";
import type { AdminPlan, AdminPlanUpsert, ComputerSize, SaasPlanKind } from "@rakazo/contracts";
import { weeklyPlanTokens } from "@rakazo/contracts";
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
  FormActions,
  Input,
  OptionSelect,
  Spinner,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  toast,
} from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { useState } from "react";
import { Notice } from "../../components/Notice";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { errorText } from "../../lib/query/user-error";
import { AdminLayout } from "./AdminShellPage";
import { PlanMarginPreview } from "./AdminTokenRates";
import { useAdminBillingCurrency } from "./billing-currency";
import { formatMinorMoney } from "./format";

interface PlanDraft {
  id: string;
  name: string;
  description: string;
  kind: SaasPlanKind;
  currency: string;
  monthlyPriceMajor: string;
  annualPriceMajor: string;
  includedCreditDollars: string;
  includedPlatformTokens: string;
  computerAllowanceDollars: string;
  computerSize: ComputerSize;
  providerPlanMonthlyId: string;
  providerPlanAnnualId: string;
  featuresText: string;
  sortOrder: string;
  active: boolean;
  isDefaultStarter: boolean;
}

const FIXED_PLAN_ORDER = ["base", "credits", "pro", "max"];

function draftFromPlan(plan: AdminPlan): PlanDraft {
  return {
    id: plan.id,
    name: plan.name,
    description: plan.description ?? "",
    kind: plan.kind,
    currency: plan.currency,
    monthlyPriceMajor: plan.monthlyPriceMinor !== null ? String(plan.monthlyPriceMinor / 100) : "",
    annualPriceMajor: plan.annualPriceMinor !== null ? String(plan.annualPriceMinor / 100) : "",
    includedCreditDollars: String(plan.includedCreditCents / 100),
    includedPlatformTokens: String(
      Math.round(
        plan.includedPlatformTokens ??
          plan.includedCreditCents * 10 + plan.computerAllowanceCents * 10,
      ),
    ),
    computerAllowanceDollars: String(plan.computerAllowanceCents / 100),
    computerSize: plan.computerSize,
    providerPlanMonthlyId: plan.providerPlanMonthlyId ?? "",
    providerPlanAnnualId: plan.providerPlanAnnualId ?? "",
    featuresText: plan.features.join("\n"),
    sortOrder: String(plan.sortOrder),
    active: plan.active,
    isDefaultStarter: plan.isDefaultStarter,
  };
}

export function AdminPlansPage() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();

  const [editing, setEditing] = useState<PlanDraft | null>(null);
  const billing = useAdminBillingCurrency();
  const currencyOptions = [
    ...new Set(["inr", "usd", "eur", billing.currency, editing?.currency ?? billing.currency]),
  ].map((value) => ({ value, label: value.toUpperCase() }));

  const { data: plans, isLoading, error } = useQuery(queries.admin.plans.list.queryOptions());

  const refreshPlans = async () => {
    await queryClient.invalidateQueries({ queryKey: queries.admin.plans.list.queryKey() });
  };

  const savePlan = useSave<PlanDraft>({
    save: async (draft, rpc) => {
      const payload: AdminPlanUpsert = {
        id: draft.id.trim().toLowerCase(),
        name: draft.name.trim(),
        description: draft.description.trim() || null,
        kind: draft.kind,
        currency: draft.currency.trim().toLowerCase() || "inr",
        monthlyPriceMinor: draft.monthlyPriceMajor.trim()
          ? Math.round(Number(draft.monthlyPriceMajor) * 100)
          : null,
        annualPriceMinor: draft.annualPriceMajor.trim()
          ? Math.round(Number(draft.annualPriceMajor) * 100)
          : null,
        includedCreditCents: Math.round(Number(draft.includedCreditDollars) * 100) || 0,
        includedPlatformTokens: Math.round(Number(draft.includedPlatformTokens)),
        computerAllowanceCents: 0,
        computerSize: draft.computerSize,
        providerPlanMonthlyId: draft.providerPlanMonthlyId.trim() || null,
        providerPlanAnnualId: draft.providerPlanAnnualId.trim() || null,
        features: draft.featuresText
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean),
        sortOrder: Math.max(0, Math.round(Number(draft.sortOrder) || 0)),
        active: draft.active,
        isDefaultStarter: draft.isDefaultStarter,
      };
      if (!payload.id || !payload.name) throw new Error(t`Enter a plan id and name.`);
      if (!/^[a-z0-9_-]+$/.test(payload.id)) {
        throw new Error(
          t`Use lowercase letters, numbers, hyphens, or underscores for the plan id.`,
        );
      }
      if (draft.monthlyPriceMajor.trim() && !Number.isFinite(Number(draft.monthlyPriceMajor))) {
        throw new Error(t`Enter a valid price.`);
      }
      if (draft.annualPriceMajor.trim() && !Number.isFinite(Number(draft.annualPriceMajor))) {
        throw new Error(t`Enter a valid annual price.`);
      }
      if (!Number.isFinite(payload.includedPlatformTokens)) {
        throw new Error(t`Enter a valid token amount.`);
      }
      if ((payload.monthlyPriceMinor ?? 0) < 0 || (payload.annualPriceMinor ?? 0) < 0) {
        throw new Error(t`Price cannot be negative.`);
      }
      if ((payload.includedPlatformTokens ?? 0) < 0) {
        throw new Error(t`Included tokens cannot be negative.`);
      }
      if (payload.annualPriceMinor != null && payload.annualPriceMinor <= 0) {
        throw new Error(t`Enter an annual price greater than zero, or leave it blank.`);
      }
      // A plan kept off pricing can be free. Customers still get it only by an admin grant.
      if (payload.active && (!payload.monthlyPriceMinor || payload.monthlyPriceMinor <= 0)) {
        throw new Error(t`Enter a price greater than zero.`);
      }
      if (
        payload.active &&
        payload.kind === "subscription" &&
        (!payload.includedPlatformTokens || payload.includedPlatformTokens <= 0)
      ) {
        throw new Error(t`Enter included tokens greater than zero.`);
      }
      await rpc.admin.plans.upsert(payload);
    },
    failed: t`Could not save plan.`,
    onSaved: async () => {
      setEditing(null);
      toast.success(t`Plan saved`);
      await refreshPlans();
    },
  });

  const toggleSave = useSave<{ id: string; active: boolean }>({
    save: async (input, rpc) => {
      await rpc.admin.plans.setActive(input);
    },
    failed: t`Could not change plan availability.`,
    onSaved: async () => {
      await refreshPlans();
    },
  });

  const orderedPlans = [...(plans ?? [])].sort((a, b) => {
    const aIndex = FIXED_PLAN_ORDER.indexOf(a.id);
    const bIndex = FIXED_PLAN_ORDER.indexOf(b.id);
    if (aIndex === -1 && bIndex === -1) return a.sortOrder - b.sortOrder;
    if (aIndex === -1) return 1;
    if (bIndex === -1) return -1;
    return aIndex - bIndex;
  });

  return (
    <AdminLayout title={<Trans>Plans & pricing</Trans>}>
      {isLoading ? (
        <div className="flex justify-center py-12">
          <Spinner />
        </div>
      ) : error ? (
        <Notice tone="error">{errorText(error, t`Could not load plans.`)}</Notice>
      ) : !plans || plans.length === 0 ? (
        <Empty className="rounded-lg border border-slate-200 bg-white py-12">
          <EmptyHeader>
            <EmptyTitle>
              <Trans>No plans configured</Trans>
            </EmptyTitle>
            <EmptyDescription>
              <Trans>Create your first subscription tier or AI credit pack.</Trans>
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs">
          <Table>
            <TableHeader>
              <TableRow className="border-b border-slate-200 bg-slate-100/90 hover:bg-slate-100/90">
                <TableHead className="text-label font-semibold tracking-wider text-slate-600 uppercase">
                  <Trans>Plan</Trans>
                </TableHead>
                <TableHead className="text-label font-semibold tracking-wider text-slate-600 uppercase">
                  <Trans>Kind</Trans>
                </TableHead>
                <TableHead className="text-label font-semibold tracking-wider text-slate-600 uppercase">
                  <Trans>Currency</Trans>
                </TableHead>
                <TableHead className="text-label font-semibold tracking-wider text-slate-600 uppercase">
                  <Trans>Monthly / Pack</Trans>
                </TableHead>
                <TableHead className="text-label font-semibold tracking-wider text-slate-600 uppercase">
                  <Trans>Annual</Trans>
                </TableHead>
                <TableHead className="text-label font-semibold tracking-wider text-slate-600 uppercase">
                  <Trans>Included tokens</Trans>
                </TableHead>
                <TableHead className="text-label font-semibold tracking-wider text-slate-600 uppercase">
                  <Trans>Computer</Trans>
                </TableHead>
                <TableHead className="text-label font-semibold tracking-wider text-slate-600 uppercase">
                  <Trans>On / off</Trans>
                </TableHead>
                <TableHead className="text-right text-label font-semibold tracking-wider text-slate-600 uppercase">
                  <Trans>Actions</Trans>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orderedPlans.map((plan) => (
                <TableRow
                  key={plan.id}
                  className={plan.active ? "hover:bg-slate-50" : "bg-slate-50/70"}
                >
                  <TableCell>
                    <div className="space-y-1">
                      <p className="font-semibold text-slate-900">{plan.name}</p>
                      <div className="flex flex-wrap items-center gap-1">
                        {plan.isDefaultStarter ? (
                          <Badge className="border-emerald-200 bg-emerald-50 text-caption text-emerald-700">
                            <Trans>Starter</Trans>
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-label font-medium text-slate-700 uppercase">
                    {plan.kind === "credit_pack" ? t`Top-up` : t`Subscription`}
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary" className="uppercase">
                      {plan.currency}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-medium text-slate-900 tabular-nums">
                    {plan.monthlyPriceMinor !== null
                      ? formatMinorMoney(plan.monthlyPriceMinor, plan.currency)
                      : "—"}
                  </TableCell>
                  <TableCell className="font-medium text-slate-700 tabular-nums">
                    {plan.kind === "subscription" && plan.annualPriceMinor !== null
                      ? formatMinorMoney(plan.annualPriceMinor, plan.currency)
                      : "—"}
                  </TableCell>
                  <TableCell className="font-medium text-slate-900 tabular-nums">
                    {Math.round(
                      plan.includedPlatformTokens ??
                        plan.includedCreditCents * 10 + plan.computerAllowanceCents * 10,
                    ).toLocaleString()}{" "}
                    {plan.kind === "credit_pack" ? (
                      <Trans>tokens</Trans>
                    ) : (
                      <Trans>tokens / month</Trans>
                    )}
                    {plan.kind === "subscription" ? (
                      <span className="mt-1 block text-label font-normal text-slate-600">
                        {weeklyPlanTokens(
                          Math.round(
                            plan.includedPlatformTokens ??
                              plan.includedCreditCents * 10 + plan.computerAllowanceCents * 10,
                          ),
                        ).toLocaleString()}{" "}
                        <Trans>tokens / week</Trans>
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-slate-700">{plan.computerSize}</TableCell>
                  <TableCell>
                    <Switch
                      aria-label={t`Show ${plan.name} to customers`}
                      checked={plan.active}
                      disabled={toggleSave.pending}
                      onCheckedChange={(checked) =>
                        toggleSave.run({ id: plan.id, active: checked })
                      }
                    />
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="rounded-lg"
                      aria-label={t`Edit plan`}
                      onClick={() => setEditing(draftFromPlan(plan))}
                    >
                      <Pencil className="size-3.5 text-orange-600" aria-hidden />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent
          data-theme="light"
          className="max-h-[90dvh] overflow-y-auto rounded-lg sm:max-w-lg"
        >
          <DialogHeader>
            <DialogTitle>
              <Trans>Edit plan</Trans>
            </DialogTitle>
          </DialogHeader>
          {editing ? (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                savePlan.run(editing);
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="plan-name">
                    <Trans>Display name</Trans>
                  </FieldLabel>
                  <Input
                    id="plan-name"
                    size="sm"
                    value={editing.name}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    placeholder="Pro"
                    required
                  />
                </Field>
              </div>

              <Field>
                <FieldLabel htmlFor="plan-desc">
                  <Trans>Summary</Trans>
                </FieldLabel>
                <Input
                  id="plan-desc"
                  size="sm"
                  value={editing.description}
                  onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                />
              </Field>

              <div className="grid gap-3 sm:grid-cols-3">
                <Field>
                  <FieldLabel htmlFor="plan-kind">
                    <Trans>Kind</Trans>
                  </FieldLabel>
                  <OptionSelect
                    id="plan-kind"
                    size="sm"
                    value={editing.kind}
                    disabled={["base", "credits", "pro", "max"].includes(editing.id)}
                    onValueChange={(v) => setEditing({ ...editing, kind: v as SaasPlanKind })}
                    options={[
                      { value: "subscription", label: t`Subscription` },
                      { value: "credit_pack", label: t`Credit pack` },
                    ]}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="plan-currency">
                    <Trans>Currency</Trans>
                  </FieldLabel>
                  <OptionSelect
                    id="plan-currency"
                    size="sm"
                    value={editing.currency}
                    onValueChange={(v) => setEditing({ ...editing, currency: v })}
                    options={currencyOptions}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="plan-size">
                    <Trans>Computer size</Trans>
                  </FieldLabel>
                  <OptionSelect
                    id="plan-size"
                    size="sm"
                    value={editing.computerSize}
                    onValueChange={(v) =>
                      setEditing({ ...editing, computerSize: v as ComputerSize })
                    }
                    options={[
                      { value: "standard", label: t`Standard` },
                      { value: "large", label: t`Large` },
                    ]}
                  />
                </Field>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="plan-monthly">
                    <Trans>Monthly / pack price</Trans>
                  </FieldLabel>
                  <Input
                    id="plan-monthly"
                    size="sm"
                    type="number"
                    min="0"
                    step="0.01"
                    value={editing.monthlyPriceMajor}
                    onChange={(e) => setEditing({ ...editing, monthlyPriceMajor: e.target.value })}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="plan-annual">
                    <Trans>Annual price</Trans>
                  </FieldLabel>
                  <Input
                    id="plan-annual"
                    size="sm"
                    type="number"
                    min="0"
                    step="0.01"
                    value={editing.annualPriceMajor}
                    onChange={(e) => setEditing({ ...editing, annualPriceMajor: e.target.value })}
                  />
                </Field>
              </div>

              <Field>
                <FieldLabel htmlFor="plan-tokens">
                  <Trans>Included platform tokens a month</Trans>
                </FieldLabel>
                <Input
                  id="plan-tokens"
                  size="sm"
                  type="number"
                  min="0"
                  step="1"
                  value={editing.includedPlatformTokens}
                  onChange={(e) =>
                    setEditing({ ...editing, includedPlatformTokens: e.target.value })
                  }
                />
                {editing.kind === "subscription" ? (
                  <p className="text-body-sm text-muted-foreground">
                    {weeklyPlanTokens(Number(editing.includedPlatformTokens) || 0).toLocaleString()}{" "}
                    <Trans>tokens a week</Trans>
                  </p>
                ) : null}
              </Field>
              <PlanMarginPreview
                priceMinor={Math.round(Number(editing.monthlyPriceMajor || 0) * 100)}
                currency={editing.currency}
                tokens={Number(editing.includedPlatformTokens) || 0}
              />

              <div className="grid gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="plan-ext-m">
                    <Trans>Gateway monthly plan ID</Trans>
                  </FieldLabel>
                  <Input
                    id="plan-ext-m"
                    size="sm"
                    value={editing.providerPlanMonthlyId}
                    onChange={(e) =>
                      setEditing({ ...editing, providerPlanMonthlyId: e.target.value })
                    }
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="plan-ext-y">
                    <Trans>Gateway annual plan ID</Trans>
                  </FieldLabel>
                  <Input
                    id="plan-ext-y"
                    size="sm"
                    value={editing.providerPlanAnnualId}
                    onChange={(e) =>
                      setEditing({ ...editing, providerPlanAnnualId: e.target.value })
                    }
                  />
                </Field>
              </div>

              <Field>
                <FieldLabel htmlFor="plan-features">
                  <Trans>Features (one per line)</Trans>
                </FieldLabel>
                <Textarea
                  id="plan-features"
                  rows={3}
                  value={editing.featuresText}
                  onChange={(e) => setEditing({ ...editing, featuresText: e.target.value })}
                />
              </Field>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                <Field orientation="horizontal" className="w-auto items-center gap-2">
                  <Switch
                    id="plan-active"
                    checked={editing.active}
                    onCheckedChange={(checked) => setEditing({ ...editing, active: checked })}
                  />
                  <FieldLabel htmlFor="plan-active">
                    <Trans>Visible on pricing</Trans>
                  </FieldLabel>
                </Field>
                <Field orientation="horizontal" className="w-auto items-center gap-2">
                  <Switch
                    id="plan-starter"
                    checked={editing.isDefaultStarter}
                    onCheckedChange={(checked) =>
                      setEditing({ ...editing, isDefaultStarter: checked })
                    }
                  />
                  <FieldLabel htmlFor="plan-starter">
                    <Trans>Default starter plan</Trans>
                  </FieldLabel>
                </Field>
              </div>

              <FormActions>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="rounded-lg"
                  onClick={() => setEditing(null)}
                >
                  <Trans>Cancel</Trans>
                </Button>
                <Button type="submit" size="sm" className="rounded-lg" disabled={savePlan.pending}>
                  <Trans>Save plan</Trans>
                </Button>
              </FormActions>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
}
