import { Plural } from "@lingui/react/macro";
import type { BotAvatarSet, MessageBlock } from "@rakazo/contracts";
import type { ToolStep } from "@rakazo/core";
import { splitPeerLabel } from "@rakazo/core";
import type { GroupAvatarMember } from "@rakazo/ui-web";
import {
  BotAvatar,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  GroupAvatar,
} from "@rakazo/ui-web";
import { ChevronRight } from "lucide-react";
import { useLiveActivityView } from "../../lib/chat/live-run-activity";
import { toolStepCount } from "../../lib/chat/tool-activity-view";
import { LIVE_TOOL_STEP_WINDOW, ToolSteps } from "../messages/ToolActivityDisclosure";

export function CollaborationMarker({
  color,
  avatarSet,
  identity,
  label,
  peerName,
  onClick,
}: {
  color: string;
  avatarSet?: BotAvatarSet;
  identity: string;
  label: string;
  peerName: string;
  onClick: () => void;
}) {
  const parts = splitPeerLabel(label, peerName);
  return (
    <div className="flex min-w-0 max-w-full justify-center">
      <button
        type="button"
        data-testid="peer-receipt-chip"
        aria-label={label}
        onClick={onClick}
        className="inline-flex max-w-full items-center gap-1 rounded-full px-2.5 py-1 text-body-sm text-muted-foreground transition-colors hover:text-foreground/75 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
      >
        {parts.before ? <span className="whitespace-pre-wrap">{parts.before}</span> : null}
        <BotAvatar avatarSet={avatarSet} color={color} identity={identity} size={16} />
        {parts.name ? (
          <span dir="auto" className="truncate font-medium">
            {parts.name}
          </span>
        ) : null}
        {parts.after ? <span className="whitespace-pre-wrap">{parts.after}</span> : null}
      </button>
    </div>
  );
}

/**
 * The working bot with what it is doing right now, such as its current tool call, how long it
 * has been going, and the steps so far when the chat does not show them already.
 */
export function LiveActivityCard({
  bots,
  messages,
  startedAt,
  routine,
  steps,
}: {
  bots: GroupAvatarMember[];
  messages: readonly { id: string; blocks: readonly MessageBlock[] }[];
  startedAt?: string;
  routine?: string;
  steps?: readonly ToolStep[];
}) {
  const { dialogue, detail, elapsed } = useLiveActivityView({ messages, startedAt, routine });
  return (
    <div data-testid="live-activity" className="flex min-w-0 items-start gap-2.5 px-1">
      <GroupAvatar members={bots} size={36} />
      <div className="flex min-h-9 min-w-0 flex-1 flex-col justify-center">
        <span
          key={dialogue}
          role="status"
          dir="auto"
          className="block min-w-0 truncate text-body-lg text-muted-foreground animate-in fade-in-0 slide-in-from-bottom-1 duration-150 motion-reduce:animate-none"
        >
          <span className="text-shimmer">{dialogue}</span>
        </span>
        {detail || elapsed ? (
          <span className="flex min-w-0 items-center gap-2 text-label text-muted-foreground">
            {detail ? (
              <span
                dir="auto"
                data-testid="live-activity-detail"
                className="min-w-0 truncate rounded-full bg-muted px-2 py-px font-medium"
              >
                {detail}
              </span>
            ) : null}
            {elapsed ? <span className="shrink-0 tabular-nums">{elapsed}</span> : null}
          </span>
        ) : null}
        {steps?.length ? (
          <Collapsible className="group mt-0.5">
            <CollapsibleTrigger className="flex min-h-6 w-fit cursor-pointer items-center gap-1 rounded-md py-0.5 pe-1.5 text-label font-medium text-muted-foreground outline-none hover:text-foreground/75 focus-visible:ring-2 focus-visible:ring-ring">
              <ChevronRight
                aria-hidden
                size={12}
                strokeWidth={1.8}
                className="transition-transform duration-150 group-data-panel-open:rotate-90 motion-reduce:transition-none"
              />
              <Plural value={toolStepCount(steps)} one="# step" other="# steps" />
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="ms-[5px] mt-0.5 border-s border-border ps-3">
                <ToolSteps
                  steps={steps}
                  currentIndex={steps.length - 1}
                  limit={LIVE_TOOL_STEP_WINDOW}
                />
              </div>
            </CollapsibleContent>
          </Collapsible>
        ) : null}
      </div>
    </div>
  );
}
