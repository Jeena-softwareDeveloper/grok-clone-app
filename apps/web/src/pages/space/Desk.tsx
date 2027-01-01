import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot } from "@rakazo/contracts";
import { activitySections, composerDraftKey } from "@rakazo/core";
import { BotAvatar, Button } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { replaceComposerDraft } from "../../lib/composer/composer-draft";
import { useSpaceQueries } from "../../lib/query/query";

const EXAMPLES = [
  "Reply to the customer in a short, friendly note.",
  "Send me a summary of today's work.",
  "Summarize the file I share next.",
] as const;

export function Desk({
  bots,
  userName,
  onOpenBot,
}: {
  bots: readonly Bot[];
  userName: string;
  onOpenBot: (botId: string, draft?: string) => void;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const live = { refetchOnWindowFocus: "always" } as const;
  const active = useQuery(queries.runs.list.queryOptions({ input: { filter: "active" }, ...live }));
  const recent = useQuery(queries.runs.list.queryOptions({ input: { filter: "recent" }, ...live }));
  const sections = useMemo(
    () =>
      activitySections({
        active: active.data?.runs ?? [],
        recent: recent.data?.runs ?? [],
        bots,
        groups: [],
      }),
    [active.data?.runs, recent.data?.runs, bots],
  );
  const botsById = useMemo(() => new Map(bots.map((bot) => [bot.id, bot])), [bots]);
  const working = new Set(sections.working.map((run) => run.botId));
  const needs = sections.attention;
  const done = sections.recent.slice(0, 5);
  const fresh = needs.length === 0 && done.length === 0 && working.size === 0;
  const giveWork = () => {
    const bot = bots.find((item) => !working.has(item.id)) ?? bots[0];
    if (bot) onOpenBot(bot.id);
  };

  return (
    <main data-testid="desk" className="rk-scroll h-full overflow-y-auto bg-background px-6 py-8">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
        <header className="flex items-end justify-between gap-4">
          <div>
            <p className="text-body text-muted-foreground">
              <Trans>Desk</Trans>
            </p>
            <h1 className="text-3xl font-semibold tracking-tight text-foreground">
              {userName ? t`Hello, ${userName}` : t`Hello`}
            </h1>
          </div>
          <Button size="lg" onClick={giveWork} disabled={bots.length === 0}>
            <Trans>Give work</Trans>
          </Button>
        </header>

        {needs.length > 0 ? (
          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold">
              <Trans>Needs you</Trans>
            </h2>
            <ul className="flex flex-col gap-2">
              {needs.map((run) => {
                const bot = botsById.get(run.botId);
                return (
                  <li key={run.runId}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-start"
                      onClick={() => onOpenBot(run.botId)}
                    >
                      {bot ? (
                        <BotAvatar
                          identity={bot.id}
                          color={bot.color}
                          avatarSet={bot.avatarSet}
                          size={40}
                        />
                      ) : null}
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{bot?.name ?? run.botId}</span>
                        <span className="block truncate text-body-sm text-muted-foreground">
                          {run.promptSnippet || t`Waiting for you`}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">
            <Trans>Your team</Trans>
          </h2>
          {bots.length === 0 ? (
            <p className="text-body text-muted-foreground">
              <Trans>No bots yet.</Trans>
            </p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {bots.map((bot) => (
                <li key={bot.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-start"
                    onClick={() => onOpenBot(bot.id)}
                  >
                    <BotAvatar
                      identity={bot.id}
                      color={bot.color}
                      avatarSet={bot.avatarSet}
                      size={bots.length === 1 ? 56 : 40}
                    />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{bot.name}</span>
                      <span className="block text-body-sm text-muted-foreground">
                        {needs.some((run) => run.botId === bot.id)
                          ? t`Needs you`
                          : working.has(bot.id)
                            ? t`Working`
                            : t`Free`}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {fresh && bots[0] ? (
          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold">
              <Trans>Try a task</Trans>
            </h2>
            <ul className="flex flex-col gap-2">
              {EXAMPLES.map((example) => (
                <li key={example}>
                  <button
                    type="button"
                    className="w-full rounded-2xl border border-border bg-card px-4 py-3 text-start"
                    onClick={() => onOpenBot(bots[0]!.id, example)}
                  >
                    {example}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : done.length > 0 ? (
          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold">
              <Trans>Done recently</Trans>
            </h2>
            <ul className="flex flex-col gap-2">
              {done.map((run) => {
                const bot = botsById.get(run.botId);
                return (
                  <li key={run.runId}>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-start"
                      onClick={() => onOpenBot(run.botId)}
                    >
                      <span className="truncate">
                        {run.promptSnippet || bot?.name || t`Finished`}
                      </span>
                      <span className="shrink-0 text-body-sm text-muted-foreground">
                        {bot?.name}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>
    </main>
  );
}

export function openBotWithDraft(
  botId: string,
  draft: string | undefined,
  navigate: (path: string) => void,
) {
  if (draft) replaceComposerDraft(composerDraftKey({ botId }), draft, []);
  navigate(`/app/${botId}`);
}
