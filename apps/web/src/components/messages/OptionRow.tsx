import { Button, cn } from "@rakazo/ui-web";
import type { ReactNode } from "react";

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
        "h-auto min-h-12 w-full min-w-0 items-start justify-start gap-3 whitespace-normal rounded-xl border border-border bg-card px-3 py-2.5 text-start text-body-lg font-medium leading-snug shadow-2xs transition-all hover:border-input hover:bg-background dark:bg-muted/60 dark:hover:bg-accent",
        selected && "selection-highlight-card",
        (selected || dimmed) && "disabled:opacity-100",
        dimmed && "border-border/60 bg-muted/40 text-foreground/40 shadow-none",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "mt-0.5 grid size-8 shrink-0 place-items-center rounded-full border border-border bg-muted text-body-sm font-semibold text-muted-foreground",
          selected && "border-transparent bg-primary text-primary-foreground",
          dimmed && "bg-foreground/5 text-foreground/40",
        )}
      >
        {letter}
      </span>
      <span className="min-w-0 flex-1">{children}</span>
    </Button>
  );
}
