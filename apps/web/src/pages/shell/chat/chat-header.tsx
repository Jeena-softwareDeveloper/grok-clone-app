import { useLingui } from "@lingui/react/macro";
import type { Bot, Group, ThreadSnapshot } from "@rakazo/contracts";
import { MEETING_CALENDAR_RETURN_PARAM, usesBrandLogoAvatar } from "@rakazo/contracts";
import { BotAvatar, Button, GroupAvatar } from "@rakazo/ui-web";
import { Gift, Menu, PanelRight, Video } from "lucide-react";
import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useBilling } from "../../../components/billing/SubscriptionGate";
import { lazyOverlay } from "../../../components/ErrorBoundary";
import { IconTooltip } from "../../../components/IconTooltip";
import { InviteDialog } from "../../../components/spaces/InviteDialog";
import { WindowChrome } from "../../../components/WindowChrome";
import { desktopBridge, windowChromeKind } from "../../../lib/platform/desktop";
import { usePreloadRecoveryState } from "../../../lib/platform/preload-recovery";
import { MessagePinsMenu } from "./message-pins";

const MeetingsDialog = lazyOverlay(() =>
  import("../meetings/meetings-dialog").then((module) => module.default),
);

/** The floating header over the transcript: navigation, the chat's name, meetings and invite. */
export function ChatHeader({
  inGroup,
  active,
  activeGroup,
  activeSnapshot,
  meetingsEnabled,
  panelOpen,
  onOpenNavigation,
  onTogglePanel,
}: {
  inGroup: boolean;
  active: Bot | undefined;
  activeGroup: Group | undefined;
  activeSnapshot: ThreadSnapshot | null;
  meetingsEnabled?: boolean;
  panelOpen: boolean;
  onOpenNavigation: () => void;
  onTogglePanel: () => void;
}) {
  const { t } = useLingui();
  const referral = useBilling().status?.referral;
  const [inviteOpen, setInviteOpen] = useState(false);
  const macChrome = windowChromeKind(desktopBridge()) === "darwin";
  return (
    <div
      data-testid="chat-header"
      className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-background/95 px-4 backdrop-blur-md md:px-5"
    >
      <div className="flex min-w-0 items-center gap-2">
        {macChrome ? <WindowChrome className="md:hidden" /> : null}
        <Button
          variant="ghost"
          size="icon-lg"
          data-navigation-trigger=""
          aria-label={t`Open navigation`}
          onClick={onOpenNavigation}
          className="app-no-drag md:hidden"
        >
          <Menu strokeWidth={1.75} className="size-4" />
        </Button>
        {/* With no bot or group the chip has nothing to open, so it is left out. */}
        {inGroup || active ? (
          <Button
            variant="ghost"
            size="lg"
            data-testid="bot-settings-trigger"
            aria-expanded={panelOpen}
            onClick={onTogglePanel}
            className="app-no-drag -ms-1.5 min-w-0 gap-2.5 px-2"
          >
            {inGroup ? (
              <GroupAvatar
                members={activeSnapshot?.members ?? activeGroup?.members ?? []}
                size={42}
              />
            ) : active ? (
              <BotAvatar
                avatarSet={active.avatarSet}
                brandLogo={usesBrandLogoAvatar(active)}
                color={active.color}
                identity={active.id}
                size={42}
                status={active.status}
              />
            ) : null}
            <span className="flex min-w-0 items-center gap-2.5">
              <span
                className="block truncate text-heading3 font-semibold text-foreground"
                dir="auto"
              >
                {inGroup
                  ? (activeGroup?.name ?? activeSnapshot?.groupName ?? t`Group`)
                  : active?.name}
              </span>
              {!inGroup && active ? (
                <span className="hidden shrink-0 items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 py-0.5 text-label font-medium text-foreground sm:inline-flex">
                  <span
                    aria-hidden="true"
                    className={`size-2 rounded-full bg-working-dot ${
                      activeSnapshot?.run &&
                      ["queued", "leased", "running"].includes(activeSnapshot.run.status)
                        ? "animate-pulse motion-reduce:animate-none"
                        : ""
                    }`}
                  />
                  {activeSnapshot?.run?.status === "waiting_input" ||
                  activeSnapshot?.run?.status === "waiting_takeover"
                    ? t`Needs you`
                    : activeSnapshot?.run &&
                        ["queued", "leased", "running"].includes(activeSnapshot.run.status)
                      ? t`Working`
                      : t`Free`}
                </span>
              ) : null}
            </span>
          </Button>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <MessagePinsMenu />
        {meetingsEnabled && !inGroup && active ? (
          <MeetingsControl key={active.id} botId={active.id} />
        ) : null}
        {referral && !inGroup && active ? (
          <IconTooltip label={t`Invite a friend`}>
            <Button
              variant="ghost"
              size="icon-lg"
              aria-label={t`Invite a friend`}
              onClick={() => setInviteOpen(true)}
              className="app-no-drag text-muted-foreground hover:text-foreground"
            >
              <Gift strokeWidth={1.75} className="size-4" />
            </Button>
          </IconTooltip>
        ) : null}
        {inGroup || active ? (
          <IconTooltip label={panelOpen ? t`Close panel` : t`Open panel`}>
            <Button
              variant="ghost"
              size="icon-lg"
              aria-label={panelOpen ? t`Close panel` : t`Open panel`}
              aria-pressed={panelOpen}
              onClick={onTogglePanel}
              className="app-no-drag text-muted-foreground hover:text-foreground"
            >
              <PanelRight strokeWidth={1.75} className="size-4" />
            </Button>
          </IconTooltip>
        ) : null}
      </div>
      {referral ? (
        <InviteDialog referral={referral} open={inviteOpen} onOpenChange={setInviteOpen} />
      ) : null}
    </div>
  );
}

function MeetingsControl({ botId }: { botId: string }) {
  const { t } = useLingui();
  const { botId: routeBotId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const returningToCalendar =
    routeBotId === botId && searchParams.get(MEETING_CALENDAR_RETURN_PARAM) === "1";
  const [view, setView] = usePreloadRecoveryState<"closed" | "meetings" | "calendar">(
    `meetings:${botId}`,
    returningToCalendar ? "calendar" : "closed",
  );
  useEffect(() => {
    if (!returningToCalendar) return;
    const next = new URLSearchParams(searchParams);
    next.delete(MEETING_CALENDAR_RETURN_PARAM);
    setSearchParams(next, { replace: true });
  }, [returningToCalendar, searchParams, setSearchParams]);
  return (
    <>
      <IconTooltip label={t`Meetings`}>
        <Button
          variant="ghost"
          size="icon-lg"
          aria-label={t`Meetings`}
          onClick={() => setView("meetings")}
          className="app-no-drag text-muted-foreground hover:text-foreground"
        >
          <Video strokeWidth={1.75} className="size-4" />
        </Button>
      </IconTooltip>
      {view !== "closed" ? (
        <Suspense>
          <MeetingsDialog
            botId={botId}
            showCalendar={view === "calendar"}
            onClose={() => setView("closed")}
          />
        </Suspense>
      ) : null}
    </>
  );
}
