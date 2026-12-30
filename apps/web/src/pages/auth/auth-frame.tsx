import { Trans } from "@lingui/react/macro";
import type { MascotEmotion } from "@rakazo/ui-web";
import { Button, SectionHeading } from "@rakazo/ui-web";
import { TalkingMascot } from "../../components/account/TalkingMascot";
import { WelcomeHubHero } from "../../components/account/WelcomeHubHero";
import { WindowChrome } from "../../components/WindowChrome";
import { desktopBridge, windowChromeKind } from "../../lib/platform/desktop";

export const submitClass = "mt-3 w-full";

export function AuthSplitShell({
  hideShowcaseOnMobile,
  children,
}: {
  hideShowcaseOnMobile: boolean;
  children: React.ReactNode;
}) {
  const desktop = desktopBridge();
  const server = desktop?.server;
  const hasWindowChrome = windowChromeKind(desktop) !== "none";
  return (
    <div
      className="flex min-h-dvh w-full flex-col bg-background text-foreground"
      data-rakazo-surface="auth"
    >
      {hasWindowChrome ? (
        <div className="app-drag flex items-center gap-2 px-5 py-[18px]">
          <WindowChrome />
        </div>
      ) : null}
      <div className="grid w-full flex-1 grid-cols-1 md:grid-cols-2">
        <div
          className={`${
            hideShowcaseOnMobile ? "hidden md:flex" : "flex"
          } flex-col items-center justify-center bg-background px-4 py-4 md:border-r md:border-border/70 md:px-10 md:py-8 lg:px-16`}
        >
          <WelcomeHubHero />
        </div>
        <div className="flex w-full flex-1 flex-col items-center justify-center p-0 sm:p-6 md:p-10 lg:p-14">
          {children}
        </div>
      </div>
      {server ? (
        <div className="flex justify-center pb-5">
          <Button type="button" variant="text" size="sm" onClick={() => void server.change()}>
            <Trans>Change server</Trans>
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function AuthFrame({
  title,
  surface = false,
  leading,
  emotion = "idle",
  mascotMessage,
  mascotSize = 140,
  mascotIntroKey,
  mascotReactionKey,
  onSubmit,
  children,
}: {
  title: React.ReactNode;
  surface?: boolean;
  leading?: React.ReactNode;
  emotion?: MascotEmotion;
  mascotMessage?: string | null;
  mascotSize?: number;
  mascotIntroKey?: string;
  mascotReactionKey?: string | number;
  onSubmit: (event: React.FormEvent) => void;
  children: React.ReactNode;
}) {
  const desktop = desktopBridge();
  const server = desktop?.server;
  const hasWindowChrome = windowChromeKind(desktop) !== "none";
  return (
    <div
      className="flex min-h-dvh w-full flex-col bg-background text-foreground"
      data-rakazo-surface="auth"
    >
      {hasWindowChrome ? (
        <div className="app-drag flex items-center gap-2 px-5 py-[18px]">
          <WindowChrome />
        </div>
      ) : null}
      <div className="flex flex-1 items-center justify-center px-6 py-8 md:px-10 md:pb-16">
        <div className="mx-auto grid w-full max-w-[960px] grid-cols-1 items-center gap-8 md:grid-cols-2 md:gap-12">
          <div className="order-1 flex min-h-[240px] items-center justify-center px-4 pt-20 pb-6 md:order-2 md:min-h-[380px] md:px-8 md:pt-14">
            <TalkingMascot
              size={mascotSize}
              emotion={emotion}
              message={mascotMessage}
              introKey={mascotIntroKey}
              reactionKey={mascotReactionKey}
            />
          </div>
          <form
            onSubmit={onSubmit}
            className={
              surface
                ? "order-2 mx-auto flex w-full max-w-[440px] flex-col rounded-3xl border border-border bg-card px-8 pt-8 pb-9 shadow-sm md:order-1"
                : "order-2 mx-auto flex w-full max-w-[420px] flex-col items-center md:order-1"
            }
          >
            {leading ? <div className="mb-4 self-start">{leading}</div> : null}
            <SectionHeading
              as="h1"
              aria-live="polite"
              className={
                surface
                  ? "mb-6 text-balance text-center text-display font-medium tracking-tight"
                  : "mb-7 text-balance text-center text-display font-medium tracking-tight"
              }
            >
              {title}
            </SectionHeading>
            {children}
          </form>
        </div>
      </div>
      {server ? (
        <div className="flex justify-center pb-6">
          <Button type="button" variant="text" size="sm" onClick={() => void server.change()}>
            <Trans>Change server</Trans>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
