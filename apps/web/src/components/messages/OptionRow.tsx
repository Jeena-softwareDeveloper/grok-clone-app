import { Button, cn } from "@rakazo/ui-web";
import {
  ArrowRight,
  Calendar,
  ChevronRight,
  FileText,
  ListTodo,
  MoreHorizontal,
  Search,
} from "lucide-react";
import type { ReactNode } from "react";

const OPTION_ICONS = {
  A: ListTodo,
  B: FileText,
  C: Search,
  D: Calendar,
  E: ArrowRight,
  F: MoreHorizontal,
} as const;

/** A lettered answer row for question cards; it only fills on hover, and its letter fills once chosen. */
export function OptionRow({
  letter,
  selected,
  dimmed,
  disabled,
  onClick,
  children,
}: {
  letter: string;
  selected?: boolean;
  dimmed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      disabled={disabled}
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "h-auto w-full min-w-0 justify-start gap-3 whitespace-normal rounded-xl border border-border bg-card px-3.5 py-3 text-start text-body-lg font-medium shadow-2xs transition-all hover:border-input hover:bg-background dark:bg-muted/60 dark:hover:bg-accent",
        selected && "selection-highlight-card",
        (selected || dimmed) && "disabled:opacity-100",
        dimmed && "border-border/60 bg-muted/40 text-foreground/40 shadow-none",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "grid size-8 shrink-0 place-items-center rounded-full border border-border bg-muted text-body-sm font-semibold text-muted-foreground",
          selected && "border-transparent bg-primary text-primary-foreground",
          dimmed && "bg-foreground/5 text-foreground/40",
        )}
      >
        {letter}
      </span>
      <span className="flex-1">{children}</span>
      {(() => {
        const Icon = OPTION_ICONS[letter as keyof typeof OPTION_ICONS] ?? ChevronRight;
        return (
          <Icon
            aria-hidden="true"
            size={15}
            strokeWidth={1.75}
            className="shrink-0 text-muted-foreground/75"
          />
        );
      })()}
    </Button>
  );
}
