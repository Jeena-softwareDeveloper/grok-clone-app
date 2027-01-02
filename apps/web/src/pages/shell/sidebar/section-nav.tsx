import { useLingui } from "@lingui/react/macro";
import type { LucideIcon } from "lucide-react";
import { FolderOpen, House, LayoutGrid, MessageCircle, Settings } from "lucide-react";

export type SectionId = "desk" | "chats" | "files" | "apps" | "settings";

const ITEM =
  "flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-start text-body transition-colors duration-150 hover:bg-sidebar-accent";

export function SectionNav({
  current,
  onDesk,
  onChats,
  onFiles,
  onApps,
  onSettings,
}: {
  current?: SectionId;
  onDesk: () => void;
  onChats: () => void;
  onFiles: () => void;
  onApps: () => void;
  onSettings: () => void;
}) {
  const { t } = useLingui();
  return (
    <nav aria-label={t`Sections`} className="flex flex-col gap-0.5 px-2.5 pb-2">
      <SectionNavItem icon={House} label={t`Desk`} active={current === "desk"} onClick={onDesk} />
      <SectionNavItem
        icon={MessageCircle}
        label={t`Chats`}
        active={current === "chats"}
        onClick={onChats}
      />
      <SectionNavItem
        icon={FolderOpen}
        label={t`Files`}
        active={current === "files"}
        onClick={onFiles}
      />
      <SectionNavItem
        icon={LayoutGrid}
        label={t`Apps`}
        active={current === "apps"}
        onClick={onApps}
      />
      <SectionNavItem
        icon={Settings}
        label={t`Settings`}
        active={current === "settings"}
        onClick={onSettings}
      />
    </nav>
  );
}

function SectionNavItem({
  icon: Icon,
  label,
  active,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`${ITEM} ${
        active ? "bg-sidebar-accent font-medium text-foreground" : "text-sidebar-foreground"
      }`}
      aria-current={active ? "page" : undefined}
      onClick={onClick}
    >
      <Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      {label}
    </button>
  );
}
