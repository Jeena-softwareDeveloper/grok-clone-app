import { useLingui } from "@lingui/react/macro";
import { JeenoraEmblem, SectionHeading } from "@rakazo/ui-web";
import { LayoutGrid, MessageCircle, Mic, Monitor } from "lucide-react";
import { useState } from "react";

const BADGES = [
  {
    key: "chat" as const,
    icon: MessageCircle,
    className: "left-1 top-3",
    iconClassName: "text-success",
    lineClassName: "stroke-success",
    dotClassName: "fill-success",
    path: "M 92 54 L 132 94",
    begin: "0s",
    hasDot: true,
  },
  {
    key: "computer" as const,
    icon: Monitor,
    className: "right-1 top-3",
    iconClassName: "text-link",
    lineClassName: "stroke-link",
    dotClassName: "fill-link",
    path: "M 256 54 L 216 94",
    begin: "0.48s",
    hasDot: false,
  },
  {
    key: "apps" as const,
    icon: LayoutGrid,
    className: "left-1 bottom-3",
    iconClassName: "text-warning",
    lineClassName: "stroke-warning",
    dotClassName: "fill-warning",
    path: "M 92 184 L 128 134",
    begin: "0.96s",
    hasDot: false,
  },
  {
    key: "voice" as const,
    icon: Mic,
    className: "right-1 bottom-3",
    iconClassName: "text-info",
    lineClassName: "stroke-info",
    dotClassName: "fill-info",
    path: "M 256 184 L 220 134",
    begin: "1.44s",
    hasDot: false,
  },
] as const;

/**
 * Welcome hub graphic and 3-slide feature carousel for the web and desktop landing/auth chooser,
 * featuring the transparent animated Jeenora Desk mascot and live flow pulses.
 */
export function WelcomeHubHero() {
  const { t } = useLingui();
  const [activeSlide, setActiveSlide] = useState(0);

  const badgeLabels = {
    chat: t`Chat & Tasks`,
    computer: t`Cloud PC`,
    apps: t`Apps & Tools`,
    voice: t`Voice & Calls`,
  };

  const slides = [
    {
      title: t`Your AI Desk, Always On`,
      subtitle: t`Run tasks, research, and workflows around the clock from one workspace.`,
    },
    {
      title: t`Built-in Cloud Computer`,
      subtitle: t`Browse the web, read files, and run tools safely in your own sandbox.`,
    },
    {
      title: t`Speak, Automate & Sync`,
      subtitle: t`Use voice, schedule routines, and stay synced across web and mobile.`,
    },
  ];

  const slide = slides[activeSlide] ?? slides[0]!;

  return (
    <div className="flex w-full flex-col items-center">
      <style>{`
        @keyframes jeenora-hub-float {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-3px); }
        }
        @keyframes jeenora-hub-blink-glance {
          0%, 42%, 48%, 100% { transform: scaleY(1); }
          45% { transform: scaleY(0.1); }
        }
        @keyframes jeenora-hub-orbit {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @media (prefers-reduced-motion: no-preference) {
          .jeenora-hub-mascot {
            animation: jeenora-hub-float 3.2s ease-in-out infinite;
          }
          .jeenora-hub-mascot .jeenora-emblem-eyes {
            transform-box: fill-box;
            transform-origin: center;
            animation: jeenora-hub-blink-glance 4.6s ease-in-out infinite;
          }
          .jeenora-hub-orbit {
            transform-origin: 174px 128px;
            animation: jeenora-hub-orbit 16s linear infinite;
          }
        }
      `}</style>

      <div className="mb-3 flex h-[226px] w-[306px] items-center justify-center sm:mb-5 sm:h-[256px] sm:w-[348px]">
        <div className="relative flex h-[256px] w-[348px] shrink-0 origin-center scale-[0.88] items-center justify-center sm:scale-100">
          <svg
            viewBox="0 0 348 256"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 size-full"
          >
            <circle
              cx="174"
              cy="128"
              r="72"
              fill="none"
              className="stroke-border"
              strokeWidth="1.25"
              strokeDasharray="4 6"
            />
            {BADGES.map((badge) => (
              <g key={badge.key}>
                <path
                  d={badge.path}
                  className={`${badge.lineClassName} opacity-55`}
                  strokeWidth="2"
                  strokeDasharray="5 5"
                  strokeLinecap="round"
                />
                <circle r="4.5" className={badge.dotClassName}>
                  <animateMotion
                    dur="1.9s"
                    begin={badge.begin}
                    repeatCount="indefinite"
                    path={badge.path}
                  />
                  <animate
                    attributeName="opacity"
                    values="0;1;1;0"
                    keyTimes="0;0.15;0.85;1"
                    dur="1.9s"
                    begin={badge.begin}
                    repeatCount="indefinite"
                  />
                </circle>
              </g>
            ))}
            <g className="jeenora-hub-orbit">
              <circle cx="174" cy="56" r="4" className="fill-success" />
              <circle cx="174" cy="200" r="4" className="fill-link" />
            </g>
          </svg>

          {BADGES.map((badge) => {
            const Icon = badge.icon;
            return (
              <div
                key={badge.key}
                className={`absolute flex w-[92px] flex-col items-center ${badge.className}`}
              >
                <div className="relative flex size-12 items-center justify-center rounded-2xl border border-border bg-popover shadow-sm">
                  <Icon size={20} strokeWidth={1.9} className={badge.iconClassName} />
                  {badge.hasDot ? (
                    <span className="absolute -top-1 -right-1 size-2.5 rounded-full border-2 border-card bg-success" />
                  ) : null}
                </div>
                <span className="mt-1.5 rounded-full border border-border bg-popover px-2.5 py-0.5 text-caption font-semibold whitespace-nowrap text-foreground shadow-xs">
                  {badgeLabels[badge.key]}
                </span>
              </div>
            );
          })}

          <div className="relative z-10 flex flex-col items-center justify-center">
            <div className="jeenora-hub-mascot">
              <JeenoraEmblem size={76} />
            </div>
            <span className="mt-1 text-caption font-extrabold tracking-wide text-foreground">
              <span className="text-link">JEENORA</span> DESK
            </span>
            <span className="mt-0.5 inline-flex items-center gap-1 text-caption font-bold text-success">
              <span className="size-1.5 rounded-full bg-success" />
              24/7
            </span>
          </div>
        </div>
      </div>

      <div className="w-full max-w-[380px] px-2 text-center">
        <SectionHeading
          as="h2"
          className="text-balance text-heading1 font-bold tracking-tight text-foreground"
        >
          {slide.title}
        </SectionHeading>
        <p className="mx-auto mt-2 max-w-[320px] text-body leading-relaxed text-muted-foreground">
          {slide.subtitle}
        </p>
      </div>

      <div className="mt-5 flex items-center justify-center gap-1.5" role="tablist">
        {slides.map((item, index) => {
          const active = index === activeSlide;
          return (
            <button
              key={item.title}
              type="button"
              role="tab"
              aria-selected={active}
              aria-label={item.title}
              onClick={() => setActiveSlide(index)}
              className={`h-1.5 rounded-full transition-all ${
                active ? "w-6 bg-primary" : "w-1.5 bg-border hover:bg-muted-foreground/50"
              }`}
            />
          );
        })}
      </div>
    </div>
  );
}
