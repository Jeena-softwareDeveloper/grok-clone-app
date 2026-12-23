import { Trans, useLingui } from "@lingui/react/macro";
import type { UsageBreakdownBot, UsageDateRange } from "@rakazo/contracts";
import { usageBotLabel, usageFormatters, usageHistoryBars } from "@rakazo/core/usage-model-labels";
import {
  Field,
  FieldLabel,
  OptionSelect,
  SectionHeading,
  Spinner,
  ToggleGroup,
  ToggleGroupItem,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@rakazo/ui-web";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@rakazo/ui-web/components/ui/table";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { RefObject } from "react";
import { useEffect, useState } from "react";
import { useOwnSpaces } from "../../components/integrations/space-availability";
import { Notice } from "../../components/Notice";
import { SettingsCard } from "../../components/settings/SettingsRows";
import { useSpaceQueries } from "../../lib/query/query";

export function UsageSettingsPanel({ panelRef }: { panelRef?: RefObject<HTMLDivElement | null> }) {
  const { t, i18n } = useLingui();
  const queries = useSpaceQueries();
  const [range, setRange] = useState<UsageDateRange>("30d");
  // Usage is the account's; a Space is picked only to break it down.
  const spaces = useOwnSpaces();
  const [selectedSpace, setSelectedSpace] = useState<string | null>(null);
  // A Space left while this is open goes back to all of them.
  const spaceId =
    spaces.length > 1 && spaces.some((space) => space.id === selectedSpace) ? selectedSpace : null;
  const [selectedBot, setSelectedBot] = useState<UsageBreakdownBot | null>(null);
  const botId = selectedBot?.id ?? "all";

  const input = {
    range,
    ...(spaceId ? { spaceId } : {}),
    ...(botId !== "all" ? { botId } : {}),
  };

  const { data, isError, isPlaceholderData } = useQuery({
    ...queries.usage.breakdown.queryOptions({ input }),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  const { count: number, date: dayLabel } = usageFormatters(
    i18n.locale,
    data?.overTimeUnit ?? "day",
  );

  const ranges: { id: UsageDateRange; label: string }[] = [
    { id: "today", label: t`Today` },
    { id: "7d", label: t`7 days` },
    { id: "30d", label: t`30 days` },
    { id: "all", label: t`All time` },
  ];

  // The lists keep the previous result while the next one loads; the numbers never do, nor after a failed read.
  const fresh = isPlaceholderData || isError ? undefined : data;
  const bots = data?.bots ?? (selectedBot ? [selectedBot] : []);
  const botRows = fresh?.bots ?? [];
  const routines = fresh?.routines?.some((row) => row.id) ? fresh.routines : [];
  const overTime = fresh?.overTime ?? [];
  const totals = fresh?.totals;

  // A new date range can drop the selected bot from the lists: go back to all.
  useEffect(() => {
    if (!data || isPlaceholderData) return;
    if (botId !== "all" && !data.bots.some((b) => b.id === botId)) setSelectedBot(null);
  }, [data, isPlaceholderData, botId]);

  const every = overTime.length <= 8;
  const axisPoints = every ? overTime : [overTime.at(0), overTime.at(-1)].filter((p) => p != null);

  return (
    <div
      ref={panelRef}
      tabIndex={-1}
      data-testid="usage-settings"
      className="space-y-4 outline-none"
    >
      <div className="flex flex-wrap items-end gap-3">
        {spaces.length > 1 ? (
          <Field className="min-w-[180px] flex-1">
            <FieldLabel>
              <Trans>Space</Trans>
            </FieldLabel>
            <OptionSelect
              value={spaceId ?? "all"}
              onValueChange={(id) => {
                setSelectedSpace(id === "all" ? null : id);
                setSelectedBot(null);
              }}
              aria-label={t`Space`}
              className="w-fit"
              options={[
                { value: "all", label: t`All Spaces` },
                ...spaces.map((space) => ({ value: space.id, label: space.name })),
              ]}
            />
          </Field>
        ) : null}
        <Field className="min-w-[180px] flex-1">
          <FieldLabel>
            <Trans>Bot</Trans>
          </FieldLabel>
          <OptionSelect
            value={botId}
            onValueChange={(id) => setSelectedBot(bots.find((bot) => bot.id === id) ?? null)}
            aria-label={t`Bot`}
            className="w-fit"
            options={[
              { value: "all", label: t`All bots` },
              ...bots.map((bot) => ({
                value: bot.id,
                label: usageBotLabel(bot, t`Deleted bot`, (name) => t`${name} (deleted)`),
              })),
            ]}
          />
        </Field>
        <Field className="min-w-[220px]">
          <FieldLabel>
            <Trans>Date range</Trans>
          </FieldLabel>
          <ToggleGroup
            aria-label={t`Date range`}
            value={[range]}
            onValueChange={([next]) => {
              if (next) setRange(next as UsageDateRange);
            }}
            spacing={1}
            variant="segmented"
            className="grid grid-cols-4"
          >
            {ranges.map((r) => (
              <ToggleGroupItem key={r.id} value={r.id}>
                {r.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Field>
      </div>

      <dl className="grid grid-cols-2 gap-3">
        {[
          { label: t`Runs`, value: number(totals?.runs) },
          { label: t`Calls`, value: number(totals?.modelCalls) },
        ].map((stat) => (
          <SettingsCard key={stat.label} className="py-3">
            <dt className="text-body-sm text-muted-foreground">{stat.label}</dt>
            <dd className="mt-1 text-heading3 font-medium tabular-nums text-foreground">
              {stat.value}
            </dd>
          </SettingsCard>
        ))}
      </dl>

      {overTime.length > 0 ? (
        <SettingsCard className="py-3">
          <SectionHeading variant="label" className="mb-3">
            <Trans>Usage over time</Trans>
          </SectionHeading>
          <div data-testid="usage-bars" className="flex h-24 items-end gap-1">
            {usageHistoryBars(overTime).map((point) => {
              const label = t`${dayLabel(point.date)}: ${number(point.modelCalls)} calls`;
              return (
                <Tooltip key={point.date}>
                  <TooltipTrigger
                    aria-label={label}
                    className="flex h-full min-w-0 flex-1 items-end rounded-sm focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <span
                      className={`w-full rounded-sm ${point.unknownTokens ? "bg-muted" : "bg-foreground/70"}`}
                      style={{ height: `${point.barHeight}%` }}
                    />
                  </TooltipTrigger>
                  <TooltipContent>{label}</TooltipContent>
                </Tooltip>
              );
            })}
          </div>
          <div
            data-testid="usage-axis"
            aria-hidden="true"
            className={`mt-1 flex text-caption text-muted-foreground ${every ? "gap-1" : "justify-between"}`}
          >
            {axisPoints.map((point, index) => (
              <span
                key={point.date}
                className={
                  every
                    ? "min-w-0 flex-1 truncate text-center"
                    : `whitespace-nowrap ${index === 0 ? "text-start" : "text-end"}`
                }
              >
                {dayLabel(point.date)}
              </span>
            ))}
          </div>
        </SettingsCard>
      ) : null}

      {botRows.length > 0 ? (
        <SettingsCard className="px-2 py-0">
          <Table className="text-body">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="text-muted-foreground">
                  <Trans>Bot</Trans>
                </TableHead>
                <TableHead className="text-right text-muted-foreground">
                  <Trans>Runs</Trans>
                </TableHead>
                <TableHead className="text-right text-muted-foreground">
                  <Trans>Calls</Trans>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {botRows.map((row) => (
                <TableRow key={row.id} className="hover:bg-transparent">
                  <TableCell>
                    <div className="text-foreground">
                      {usageBotLabel(row, t`Deleted bot`, (name) => t`${name} (deleted)`)}
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{number(row.runs)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {number(row.modelCalls)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </SettingsCard>
      ) : isError ? (
        <Notice tone="error">
          <Trans>Could not load usage.</Trans>
        </Notice>
      ) : !fresh ? (
        <Spinner aria-label={t`Loading usage…`} />
      ) : (
        <p className="text-body-sm text-muted-foreground">
          <Trans>No usage for this selection.</Trans>
        </p>
      )}

      {routines.length > 0 ? (
        <SettingsCard className="px-2 py-0">
          <Table className="text-body">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="text-muted-foreground">
                  <Trans>Routine</Trans>
                </TableHead>
                <TableHead className="text-right text-muted-foreground">
                  <Trans>Runs</Trans>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {routines.map((row) => (
                <TableRow key={row.id ?? "none"} className="hover:bg-transparent">
                  <TableCell>
                    <div className="text-foreground">
                      {row.id ? row.name : <Trans>Chats and other work</Trans>}
                    </div>
                    {row.botName ? (
                      <div className="text-label text-muted-foreground">{row.botName}</div>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{number(row.runs)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </SettingsCard>
      ) : null}
    </div>
  );
}
