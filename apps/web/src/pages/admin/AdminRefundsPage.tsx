import { Trans, useLingui } from "@lingui/react/macro";
import {
  Badge,
  Button,
  Checkbox,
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
  ListSearchInput,
  OptionSelect,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Notice } from "../../components/Notice";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { errorText } from "../../lib/query/user-error";
import { AdminLayout } from "./AdminShellPage";
import { AdminRevenueSplit } from "./AdminTokenRates";
import { useAdminBillingCurrency } from "./billing-currency";
import { formatMinorMoney, formatShortDate } from "./format";

export function AdminRefundsPage() {
  const { t } = useLingui();
  const formatCreditCents = useAdminBillingCurrency().creditMoney;
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();

  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [refundPaymentId, setRefundPaymentId] = useState<string | null>(null);
  const [partialAmountMajor, setPartialAmountMajor] = useState("");
  const [reason, setReason] = useState("");
  const [clawbackCredits, setClawbackCredits] = useState(true);

  const listKey = queries.admin.payments.list.queryKey({
    input: {
      status: status === "all" ? undefined : status,
      search: search || undefined,
      limit: 100,
    },
  });

  const {
    data: payments,
    isLoading,
    error,
  } = useQuery(
    queries.admin.payments.list.queryOptions({
      input: {
        status: status === "all" ? undefined : status,
        search: search || undefined,
        limit: 100,
      },
    }),
  );

  const previewQuery = useQuery({
    ...queries.admin.refunds.preview.queryOptions({
      input: { paymentId: refundPaymentId ?? "" },
    }),
    enabled: Boolean(refundPaymentId),
  });

  const refundSave = useSave<void>({
    save: async (_input, rpc) => {
      if (!refundPaymentId || !previewQuery.data) return;
      const amountMinor = partialAmountMajor.trim()
        ? Math.round(Number(partialAmountMajor) * 100)
        : previewQuery.data.refundableMinor;
      if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
        throw new Error(t`Enter a valid refund amount.`);
      }
      await rpc.admin.refunds.execute({
        paymentId: refundPaymentId,
        amountMinor,
        reason: reason.trim() || undefined,
        clawbackCredits,
      });
    },
    failed: t`Could not issue refund.`,
    onSaved: async () => {
      setRefundPaymentId(null);
      setPartialAmountMajor("");
      setReason("");
      toast.success(t`Refund processed`);
      await queryClient.invalidateQueries({ queryKey: listKey });
      await queryClient.invalidateQueries({ queryKey: queries.admin.dashboard.summary.queryKey() });
    },
  });

  return (
    <AdminLayout title={<Trans>Payments & refunds</Trans>}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="w-44">
            <OptionSelect
              size="sm"
              aria-label={t`Payment status`}
              value={status}
              onValueChange={setStatus}
              options={[
                { value: "all", label: t`All statuses` },
                { value: "captured", label: t`Captured` },
                { value: "partially_refunded", label: t`Partially refunded` },
                { value: "refunded", label: t`Refunded` },
                { value: "failed", label: t`Failed` },
              ]}
            />
          </div>

          <div className="w-full sm:w-72">
            <ListSearchInput
              query={search}
              setQuery={setSearch}
              label={t`Search payments`}
              placeholder={t`Search payment ID or email`}
            />
          </div>
        </div>

        <AdminRevenueSplit />

        {isLoading ? (
          <div className="flex justify-center py-12">
            <Spinner />
          </div>
        ) : error ? (
          <Notice tone="error">{errorText(error, t`Could not load payments.`)}</Notice>
        ) : !payments || payments.length === 0 ? (
          <Empty className="rounded-lg border border-slate-200 bg-white py-12">
            <EmptyHeader>
              <EmptyTitle>
                <Trans>No payment records found</Trans>
              </EmptyTitle>
              <EmptyDescription>
                <Trans>Captured payments and refunds appear here automatically.</Trans>
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs">
            <Table>
              <TableHeader>
                <TableRow className="border-b border-slate-200 bg-slate-100/90 hover:bg-slate-100/90">
                  <TableHead className="text-xs font-semibold tracking-wider text-slate-600 uppercase">
                    <Trans>Customer</Trans>
                  </TableHead>
                  <TableHead className="text-xs font-semibold tracking-wider text-slate-600 uppercase">
                    <Trans>Payment</Trans>
                  </TableHead>
                  <TableHead className="text-xs font-semibold tracking-wider text-slate-600 uppercase">
                    <Trans>Amount</Trans>
                  </TableHead>
                  <TableHead className="text-xs font-semibold tracking-wider text-slate-600 uppercase">
                    <Trans>Refunded</Trans>
                  </TableHead>
                  <TableHead className="text-xs font-semibold tracking-wider text-slate-600 uppercase">
                    <Trans>Status</Trans>
                  </TableHead>
                  <TableHead className="text-xs font-semibold tracking-wider text-slate-600 uppercase">
                    <Trans>Date</Trans>
                  </TableHead>
                  <TableHead className="text-right text-xs font-semibold tracking-wider text-slate-600 uppercase">
                    <Trans>Action</Trans>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payments.map((row) => {
                  const refundable = row.amountMinor - row.refundedMinor;
                  return (
                    <TableRow key={row.id}>
                      <TableCell>
                        <div className="min-w-0">
                          <p className="truncate font-medium">
                            {row.customerEmail ?? row.customerName ?? "—"}
                          </p>
                          <p className="text-body-xs text-muted-foreground">{row.kind}</p>
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-body-xs">
                        {row.providerPaymentId}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {formatMinorMoney(row.amountMinor, row.currency)}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {row.refundedMinor > 0
                          ? formatMinorMoney(row.refundedMinor, row.currency)
                          : "—"}
                      </TableCell>
                      <TableCell>
                        <Badge variant={row.status === "captured" ? "default" : "secondary"}>
                          {row.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-body-xs text-muted-foreground">
                        {formatShortDate(row.createdAt)}
                      </TableCell>
                      <TableCell className="text-right">
                        {refundable > 0 && row.status !== "failed" ? (
                          <Button
                            variant="destructive-secondary"
                            size="xs"
                            className="rounded-lg"
                            onClick={() => {
                              setRefundPaymentId(row.id);
                              setPartialAmountMajor(String(refundable / 100));
                              setReason("");
                              setClawbackCredits(true);
                            }}
                          >
                            <Trans>Refund</Trans>
                          </Button>
                        ) : (
                          <span className="text-body-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      <Dialog open={Boolean(refundPaymentId)} onOpenChange={(o) => !o && setRefundPaymentId(null)}>
        <DialogContent data-theme="light" className="rounded-lg sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              <Trans>Issue payment refund</Trans>
            </DialogTitle>
          </DialogHeader>

          {previewQuery.isLoading ? (
            <div className="flex justify-center py-6">
              <Spinner />
            </div>
          ) : previewQuery.error ? (
            <Notice tone="error">
              {errorText(previewQuery.error, t`Could not load refund details.`)}
            </Notice>
          ) : previewQuery.data ? (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                refundSave.run();
              }}
            >
              <div className="space-y-1.5 rounded-lg border bg-muted/30 p-3 text-body-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    <Trans>Original charge</Trans>
                  </span>
                  <span className="font-medium tabular-nums">
                    {formatMinorMoney(previewQuery.data.amountMinor, previewQuery.data.currency)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    <Trans>Refundable balance</Trans>
                  </span>
                  <span className="font-medium tabular-nums">
                    {formatMinorMoney(
                      previewQuery.data.refundableMinor,
                      previewQuery.data.currency,
                    )}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    <Trans>Customer AI wallet</Trans>
                  </span>
                  <span className="tabular-nums">
                    {formatCreditCents(previewQuery.data.currentCreditBalanceCents)}
                  </span>
                </div>
              </div>

              <Field>
                <FieldLabel htmlFor="refund-amount">
                  <Trans>Refund amount ({previewQuery.data.currency.toUpperCase()})</Trans>
                </FieldLabel>
                <Input
                  id="refund-amount"
                  size="sm"
                  type="number"
                  step="0.01"
                  max={previewQuery.data.refundableMinor / 100}
                  value={partialAmountMajor}
                  onChange={(e) => setPartialAmountMajor(e.target.value)}
                  required
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="refund-reason">
                  <Trans>Reason (optional)</Trans>
                </FieldLabel>
                <Input
                  id="refund-reason"
                  size="sm"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={t`Customer request`}
                />
              </Field>

              <div className="flex justify-between text-body-sm">
                <span className="text-muted-foreground">
                  <Trans>Tokens that will be removed</Trans>
                </span>
                <span className="font-medium tabular-nums">
                  {previewQuery.data.estimatedTokensRemoved.toLocaleString()}
                </span>
              </div>

              <Field orientation="horizontal" className="items-start gap-2.5">
                <Checkbox
                  id="refund-clawback"
                  checked={clawbackCredits}
                  onCheckedChange={(checked) => setClawbackCredits(checked === true)}
                />
                <FieldLabel htmlFor="refund-clawback">
                  <Trans>
                    Claw back proportional unused AI credits (est.{" "}
                    {formatCreditCents(previewQuery.data.estimatedCreditClawbackCents)})
                  </Trans>
                </FieldLabel>
              </Field>

              <FormActions>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="rounded-lg"
                  onClick={() => setRefundPaymentId(null)}
                >
                  <Trans>Cancel</Trans>
                </Button>
                <Button
                  type="submit"
                  variant="destructive"
                  size="sm"
                  className="rounded-lg"
                  disabled={refundSave.pending}
                >
                  <Trans>Confirm refund</Trans>
                </Button>
              </FormActions>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
}
