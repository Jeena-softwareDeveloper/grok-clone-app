import { Trans, useLingui } from "@lingui/react/macro";
import type { AdminUsageRange, AdminUsageRow } from "@rakazo/contracts";
import {
  Badge,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  ToggleGroup,
  ToggleGroupItem,
} from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Notice } from "../../components/Notice";
import { useSpaceQueries } from "../../lib/query/query";
import { errorText } from "../../lib/query/user-error";
import { AdminLayout, AdminStatCard } from "./AdminShellPage";

function formatCount(value: number, locale: string) {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(Math.round(value));
}

function formatTokens(value: number, locale: string) {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value);
}

function formatComputerTime(
  seconds: number,
  locale: string,
  units: { minutes: (value: string) => string; hours: (value: string) => string },
) {
  if (seconds < 3600) {
    const minutes = seconds <= 0 ? 0 : Math.max(1, Math.round(seconds / 60));
    return units.minutes(new Intl.NumberFormat(locale).format(minutes));
  }
  const hours = seconds / 3600;
  return units.hours(
    new Intl.NumberFormat(locale, { maximumFractionDigits: hours >= 10 ? 1 : 2 }).format(hours),
  );
}

function usageText(
  row: AdminUsageRow,
  locale: string,
  labels: {
    calls: string;
    input: string;
    output: string;
    tokens: string;
    speech: string;
    generations: string;
    minutes: (value: string) => string;
    hours: (value: string) => string;
  },
) {
  if (row.category === "ai_model") {
    return (
      <span className="flex flex-wrap gap-x-3 gap-y-1">
        <span>{`${formatCount(row.modelCalls, locale)} ${labels.calls}`}</span>
        <span>{`${formatCount(row.inputTokens, locale)} ${labels.input}`}</span>
        <span>{`${formatCount(row.outputTokens, locale)} ${labels.output}`}</span>
        <span>{`${formatCount(row.totalTokens, locale)} ${labels.tokens}`}</span>
      </span>
    );
  }
  if (row.category === "sandbox") return formatComputerTime(row.computerSeconds, locale, labels);
  if (row.category === "voice") return `${formatCount(row.speechUnits, locale)} ${labels.speech}`;
  if (row.category === "media")
    return `${formatCount(row.mediaGenerations, locale)} ${labels.generations}`;
  return "—";
}

export function AdminUsagePage() {
  const { t, i18n } = useLingui();
  const queries = useSpaceQueries();
  const [range, setRange] = useState<AdminUsageRange>("30d");
  const { data, isLoading, error } = useQuery(
    queries.admin.usage.summary.queryOptions({ input: { range } }),
  );

  const ranges: { id: AdminUsageRange; label: string }[] = [
    { id: "today", label: t`Today` },
    { id: "7d", label: t`7 days` },
    { id: "30d", label: t`30 days` },
    { id: "all", label: t`All` },
  ];

  return (
    <AdminLayout
      title={<Trans>Usage</Trans>}
      actions={
        <ToggleGroup
          aria-label={t`Date range`}
          value={[range]}
          onValueChange={([next]) => {
            if (next) setRange(next as AdminUsageRange);
          }}
          spacing={1}
          variant="segmented"
          size="sm"
        >
          {ranges.map((item) => (
            <ToggleGroupItem key={item.id} value={item.id}>
              {item.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      }
    >
      {isLoading ? (
        <div className="flex items-center justify-center py-16">
          <Spinner />
        </div>
      ) : error ? (
        <Notice tone="error">{errorText(error, t`Could not load usage.`)}</Notice>
      ) : !data ? null : (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-3">
            <AdminStatCard
              label={t`Model tokens`}
              value={formatCount(data.modelTokens, i18n.locale)}
            />
            <AdminStatCard
              label={t`Live computer time`}
              value={formatComputerTime(data.computerSeconds, i18n.locale, {
                minutes: (value) => t`${value} min`,
                hours: (value) => t`${value} h`,
              })}
            />
            <AdminStatCard
              label={t`Platform tokens`}
              value={formatTokens(data.platformTokens, i18n.locale)}
            />
          </div>

          {data.rows.length === 0 ? (
            <Empty className="rounded-lg border border-slate-200 bg-white py-10">
              <EmptyHeader>
                <EmptyTitle>
                  <Trans>No saved keys</Trans>
                </EmptyTitle>
                <EmptyDescription>
                  <Trans>Saved credentials and their usage appear here.</Trans>
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>
                      <Trans>Key</Trans>
                    </TableHead>
                    <TableHead>
                      <Trans>Provider</Trans>
                    </TableHead>
                    <TableHead>
                      <Trans>Usage</Trans>
                    </TableHead>
                    <TableHead className="text-right">
                      <Trans>Platform tokens</Trans>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.rows.map((row) => (
                    <TableRow
                      key={row.credentialId ?? `unassigned-${row.category}-${row.provider}`}
                    >
                      <TableCell>
                        <div className="flex min-w-0 flex-col gap-0.5">
                          <span className="truncate font-medium">{row.label}</span>
                          <span className="flex flex-wrap items-center gap-1.5 text-body-xs text-muted-foreground">
                            {row.keyHint ? <span>{row.keyHint}</span> : null}
                            {row.unassigned ? (
                              <Badge variant="outline">
                                <Trans>Not tied to a saved key</Trans>
                              </Badge>
                            ) : !row.enabled ? (
                              <Badge variant="secondary">
                                <Trans>Off</Trans>
                              </Badge>
                            ) : null}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>{row.provider}</TableCell>
                      <TableCell className="tabular-nums">
                        {usageText(row, i18n.locale, {
                          calls: t`calls`,
                          input: t`in`,
                          output: t`out`,
                          tokens: t`tokens`,
                          speech: t`speech units`,
                          generations: t`generations`,
                          minutes: (value) => t`${value} min`,
                          hours: (value) => t`${value} h`,
                        })}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatTokens(row.platformTokens, i18n.locale)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      )}
    </AdminLayout>
  );
}
