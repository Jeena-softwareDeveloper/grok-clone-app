import type { BotAvatarSet, MessageBlock } from "@rakazo/contracts";
import { usesBrandLogoAvatar } from "@rakazo/contracts";
import { splitPeerLabel } from "@rakazo/core";
import type { GroupAvatarMember } from "@rakazo/ui-web";
import { BotAvatar, GroupAvatar } from "@rakazo/ui-web";
import { useLiveActivityView } from "../../lib/chat/live-run-activity";

export function CollaborationMarker({
  color,
  avatarSet,
  brandLogo,
  identity,
  label,
  peerName,
  onClick,
}: {
  color: string;
  avatarSet?: BotAvatarSet;
  brandLogo?: boolean;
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
        <BotAvatar
          avatarSet={avatarSet}
          brandLogo={brandLogo ?? usesBrandLogoAvatar({ name: peerName, color, avatarSet })}
          color={color}
          identity={identity}
          size={16}
        />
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
 * The working bot paired with a single short, non-technical status line.
 * A one-to-one chat already shows the bot in the header, so the line stands alone there.
 */
export function LiveActivityCard({
  bots,
  messages,
  startedAt,
  routine,
  showAvatars = true,
}: {
  bots: GroupAvatarMember[];
  messages: readonly { id: string; blocks: readonly MessageBlock[] }[];
  startedAt?: string;
  routine?: string;
  showAvatars?: boolean;
}) {
  const { dialogue } = useLiveActivityView({ messages, startedAt, routine });
  return (
    <div data-testid="live-activity" className="flex min-w-0 items-center gap-2.5 px-1">
      {showAvatars ? <GroupAvatar members={bots} size={36} /> : null}
      <span
        key={dialogue}
        role="status"
        dir="auto"
        className="min-w-0 flex-1 truncate whitespace-nowrap text-body-lg text-muted-foreground animate-in fade-in-0 slide-in-from-bottom-1 duration-150 motion-reduce:animate-none"
      >
        <span className="text-shimmer">{dialogue}</span>
      </span>
    </div>
  );
}
