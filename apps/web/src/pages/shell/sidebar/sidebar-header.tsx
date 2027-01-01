import { useLingui } from "@lingui/react/macro";
import { useTimeout } from "@rakazo/chat-ui/hooks";
import type { Bot } from "@rakazo/contracts";
import { Button, JeenoraEmblem, Popover, PopoverContent, PopoverTrigger } from "@rakazo/ui-web";
import { PanelLeft, PanelLeftClose, Plus, Search } from "lucide-react";
import type { ComponentProps } from "react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { IconTooltip } from "../../../components/IconTooltip";
import { WindowChrome } from "../../../components/WindowChrome";
import { desktopBridge, windowChromeKind } from "../../../lib/platform/desktop";
import { useOrganizations } from "../../../lib/spaces/organizations";
import { useMemberLimits } from "../../../lib/spaces/space-policy";
import { useAppRail } from "../app-rail";
import { BotCreatePicker } from "../bots/bot-picker";
import type { Panel } from "../right-panel-state";

// A size class, since the Button sizes any svg without one to 16px.
const ICON = "size-4";
const TOGGLE_ICON = `${ICON} rtl:rotate-180`;
const STROKE = 1.75;

export function SidebarHeader({
  mini = false,
  createMenuOpen,
  setCreateMenuOpen,
  searchOpen = false,
  onSearch,
  setBotsSidebarCollapsedPref,
  bots,
  setMobileSidebarOpen,
  setPanel,
  navigate,
  openNewSection,
  setNewSpaceOpen,
  openAgentImport,
  allowAgentImport = true,
  setCreateBotOpen,
  onOpenMultiWorkerSettings,
}: {
  mini?: boolean;
  createMenuOpen: boolean;
  setCreateMenuOpen: (open: boolean) => void;
  searchOpen?: boolean;
  onSearch?: () => void;
  setBotsSidebarCollapsedPref: (collapsed: boolean) => void;
  bots: Bot[];
  setMobileSidebarOpen: (open: boolean) => void;
  setPanel: (panel: Panel) => void;
  navigate: (path: string) => void;
  openNewSection: () => void;
  setNewSpaceOpen: (open: boolean) => void;
  openAgentImport: () => void;
  allowAgentImport?: boolean;
  setCreateBotOpen: (open: boolean) => void;
  onOpenMultiWorkerSettings?: () => void;
}) {
  const { t } = useLingui();
  const [greetingOpen, setGreetingOpen] = useState(false);
  const [greetKey, setGreetKey] = useState(0);
  useTimeout(() => setGreetingOpen(false), greetingOpen ? 2600 : null, greetKey);
  const sayHi = () => {
    setGreetingOpen(true);
    setGreetKey((k) => k + 1);
  };
  const chromeKind = windowChromeKind(desktopBridge());
  const hasWindowChrome = chromeKind !== "none";
  // The rail holds the window controls from md up; the phone drawer still needs them.
  const rail = useAppRail();
  const toggleLabel = mini ? t`Show bots` : t`Minimize bots`;
  // In the icon rail the actions stack, so a label above or below covers its neighbour.
  const labelSide = mini ? "inline-end" : undefined;
  // In the rail the buttons share the bot tiles' box, so hover shapes line up. Elsewhere they
  // float like the chat header's.
  const railTile = mini ? "size-12 rounded-xl text-muted-foreground" : "";
  // The collapsed rail pins its restore button beside the macOS traffic lights.
  const pinnedToggle = chromeKind === "darwin" && !rail;
  // Beside the rail, the first tile lines up with the rail's, below the window controls.
  const miniPadding = hasWindowChrome ? (rail ? "pt-10 pb-3" : "pt-5 pb-3") : "pt-0.5 pb-4.5";
  const toggle = (
    <IconTooltip label={toggleLabel} side={labelSide}>
      <Button
        variant="ghost"
        size="icon-lg"
        className={`app-no-drag hidden text-muted-foreground hover:text-foreground md:inline-flex ${mini && pinnedToggle ? "fixed start-23 top-2 z-20" : railTile}`}
        aria-label={toggleLabel}
        data-testid={mini ? "restore-bots-sidebar" : "minimize-bots-sidebar"}
        onClick={() => setBotsSidebarCollapsedPref(!mini)}
      >
        {mini ? (
          <PanelLeft className={TOGGLE_ICON} strokeWidth={STROKE} aria-hidden="true" />
        ) : (
          <PanelLeftClose className={TOGGLE_ICON} strokeWidth={STROKE} aria-hidden="true" />
        )}
      </Button>
    </IconTooltip>
  );
  const logo = (
    <button
      type="button"
      data-testid="jeenora-logo-greet"
      aria-label={t`Say hi to Jeenora Desk`}
      onClick={sayHi}
      className="app-no-drag flex min-w-0 items-center gap-2 rounded-lg px-1.5 py-1 text-start transition-transform hover:bg-accent/60 active:scale-95"
    >
      <JeenoraEmblem size={28} greeting={greetingOpen} className="shrink-0" />
      <span className="truncate text-body font-semibold tracking-tight text-foreground">
        {t`Jeenora Desk`}
      </span>
    </button>
  );
  return (
    <div
      className={`app-drag flex ${mini ? `flex-col items-center gap-1 px-0 ${miniPadding}` : "sticky top-0 z-10 h-14 shrink-0 items-center justify-between gap-2 bg-sidebar px-3"}`}
    >
      {mini ? (
        <div className="flex flex-col items-center gap-2">
          {hasWindowChrome ? <WindowChrome className={rail ? "md:hidden" : undefined} /> : null}
          {toggle}
        </div>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-1">
          {hasWindowChrome ? <WindowChrome besideRail={rail} /> : null}
          {logo}
        </div>
      )}
      {mini ? null : (
        <div className="relative flex items-center gap-0.5">
          {onSearch ? (
            <IconTooltip label={t`Search`} side={labelSide}>
              <Button
                variant="ghost"
                size="icon-lg"
                aria-label={t`Search`}
                aria-pressed={searchOpen}
                data-testid="sidebar-search-trigger"
                onClick={onSearch}
                className="app-no-drag text-muted-foreground hover:text-foreground"
              >
                <Search className={ICON} strokeWidth={STROKE} aria-hidden="true" />
              </Button>
            </IconTooltip>
          ) : null}
          <Popover open={createMenuOpen} onOpenChange={setCreateMenuOpen}>
            <IconTooltip label={t`Create`} side={labelSide}>
              <PopoverTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    className="app-no-drag text-muted-foreground hover:text-foreground"
                  />
                }
                aria-label={t`Create`}
                data-testid="create-menu-trigger"
              >
                <Plus className={ICON} strokeWidth={STROKE} aria-hidden="true" />
              </PopoverTrigger>
            </IconTooltip>
            {createMenuOpen ? (
              <PopoverContent
                align="end"
                className="app-no-drag w-auto gap-0 overflow-hidden p-0 data-closed:animate-none"
              >
                <PolicyBotCreatePicker
                  bots={bots}
                  onCreateBot={() => {
                    setCreateMenuOpen(false);
                    setMobileSidebarOpen(false);
                    setCreateBotOpen(true);
                  }}
                  onImportAgent={
                    allowAgentImport
                      ? () => {
                          setCreateMenuOpen(false);
                          setMobileSidebarOpen(false);
                          openAgentImport();
                        }
                      : undefined
                  }
                  onOpenBot={(id) => {
                    setCreateMenuOpen(false);
                    setMobileSidebarOpen(false);
                    navigate(`/app/${id}`);
                  }}
                  onCreateGroup={() => {
                    setCreateMenuOpen(false);
                    setMobileSidebarOpen(false);
                    setPanel("create-group");
                  }}
                  onCreateSection={() => {
                    setCreateMenuOpen(false);
                    setMobileSidebarOpen(false);
                    openNewSection();
                  }}
                  onCreateSpace={() => {
                    setCreateMenuOpen(false);
                    setMobileSidebarOpen(false);
                    setNewSpaceOpen(true);
                  }}
                  onOpenMultiWorkerSettings={
                    onOpenMultiWorkerSettings
                      ? () => {
                          setCreateMenuOpen(false);
                          setMobileSidebarOpen(false);
                          onOpenMultiWorkerSettings();
                        }
                      : undefined
                  }
                />
              </PopoverContent>
            ) : null}
          </Popover>
        </div>
      )}
      {greetingOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              key={greetKey}
              data-testid="jeenora-logo-greeting-stage"
              role="status"
              aria-live="polite"
              className="pointer-events-none fixed start-16 top-16 z-50 flex items-center gap-3"
            >
              <button
                type="button"
                aria-label={t`Dismiss Jeenora Desk greeting`}
                onClick={() => setGreetingOpen(false)}
                className="jeenora-hop-mascot pointer-events-auto relative flex flex-col items-center rounded-full p-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
              >
                <JeenoraEmblem size={68} greeting />
                <span
                  aria-hidden="true"
                  className="jeenora-hop-shadow -mt-1 h-2 w-10 rounded-full bg-foreground/25 blur-[2px]"
                />
              </button>
              <span className="jeenora-hop-bubble rounded-2xl border border-border bg-popover px-3.5 py-2 text-body font-semibold text-popover-foreground shadow-lg">
                {t`Hii!`}
              </span>
            </div>,
            document.body,
          )
        : null}
      {mini ? (
        <div className="relative flex flex-col items-center gap-0.5">
          <Popover open={createMenuOpen} onOpenChange={setCreateMenuOpen}>
            <IconTooltip label={t`Create`} side={labelSide}>
              <PopoverTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    className={`app-no-drag text-muted-foreground hover:text-foreground ${railTile}`}
                  />
                }
                aria-label={t`Create`}
                data-testid="create-menu-trigger"
              >
                <Plus className={ICON} strokeWidth={STROKE} aria-hidden="true" />
              </PopoverTrigger>
            </IconTooltip>
            {createMenuOpen ? (
              <PopoverContent
                align="end"
                className="app-no-drag w-auto gap-0 overflow-hidden p-0 data-closed:animate-none"
              >
                <PolicyBotCreatePicker
                  bots={bots}
                  onCreateBot={() => {
                    setCreateMenuOpen(false);
                    setMobileSidebarOpen(false);
                    setCreateBotOpen(true);
                  }}
                  onImportAgent={
                    allowAgentImport
                      ? () => {
                          setCreateMenuOpen(false);
                          setMobileSidebarOpen(false);
                          openAgentImport();
                        }
                      : undefined
                  }
                  onOpenBot={(id) => {
                    setCreateMenuOpen(false);
                    setMobileSidebarOpen(false);
                    navigate(`/app/${id}`);
                  }}
                  onCreateGroup={() => {
                    setCreateMenuOpen(false);
                    setMobileSidebarOpen(false);
                    setPanel("create-group");
                  }}
                  onCreateSection={() => {
                    setCreateMenuOpen(false);
                    setMobileSidebarOpen(false);
                    openNewSection();
                  }}
                  onCreateSpace={() => {
                    setCreateMenuOpen(false);
                    setMobileSidebarOpen(false);
                    setNewSpaceOpen(true);
                  }}
                  onOpenMultiWorkerSettings={
                    onOpenMultiWorkerSettings
                      ? () => {
                          setCreateMenuOpen(false);
                          setMobileSidebarOpen(false);
                          onOpenMultiWorkerSettings();
                        }
                      : undefined
                  }
                />
              </PopoverContent>
            ) : null}
          </Popover>
        </div>
      ) : null}
    </div>
  );
}

/** Mounted with the menu, so Space policy and workspace mode are read only once it opens. */
function PolicyBotCreatePicker(
  props: Omit<ComponentProps<typeof BotCreatePicker>, "createLocked" | "multiWorkerEnabled">,
) {
  const { organizations, activeOrganizationId } = useOrganizations();
  const activeOrganization = organizations.find((org) => org.id === activeOrganizationId);
  const multiWorkerEnabled = activeOrganization?.workspaceMode === "multi_worker";
  return (
    <BotCreatePicker
      {...props}
      createLocked={useMemberLimits().botsLocked}
      multiWorkerEnabled={multiWorkerEnabled}
    />
  );
}
