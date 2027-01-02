import type { BotAvatarSet, BotColorDef } from "@rakazo/contracts";
import {
  BOT_COLOR_LIST,
  BOT_COLORS,
  isIllustratedSet,
  parseBotAvatarValue,
} from "@rakazo/contracts";
import type { AvatarEyes, LogoAvatarActivity } from "@rakazo/core";
import {
  avatarEyeRects,
  avatarIdentitySeed,
  avatarPhaseMs,
  avatarSharedTimeMs,
  botEyeTone,
  DEFAULT_BOT_AVATAR_COLOR,
  isRunWorking,
  logoAvatarStatusActivity,
  ORGANIC_AVATAR_EYES,
  ORGANIC_AVATAR_VIEWBOX,
  organicAvatarEyeTilt,
  organicAvatarPath,
  resolvePersonaColorDef,
  SHIPPED_BOT_AVATAR_EYES,
  SHIPPED_BOT_AVATAR_SHAPE_KEYS,
  SHIPPED_BOT_AVATAR_SHAPES,
  SHIPPED_BOT_AVATAR_VIEWBOX,
  shippedBotAvatarShapePath,
} from "@rakazo/core";
import type { ComponentProps, CSSProperties } from "react";
import { lazy, memo, Suspense, useId, useLayoutEffect, useMemo, useState } from "react";
import { useBotAvatarActivity } from "./bot-avatar-activity.js";
import { useAvatarGaze } from "./hooks/use-avatar-gaze.js";
import { useAvatarMotionVisibility } from "./hooks/use-avatar-motion-visibility.js";
import { syncAvatarAnimations } from "./lib/sync-avatar-animations.js";
import { cn } from "./lib/utils.js";
import { LogoAvatar } from "./logo-avatar.js";
import "./styles.css";

const IllustratedAvatar = lazy(() =>
  import("./illustrated-avatar.js").catch(() => ({
    default: ({ color, identity, size }: BotAvatarProps) => (
      <BotAvatar color={color} identity={identity} size={size} activity="idle" />
    ),
  })),
);

export type { BotColorDef };
export { BOT_COLOR_LIST, BOT_COLORS, DEFAULT_BOT_AVATAR_COLOR, resolvePersonaColorDef };

export const BOT_SHAPES = SHIPPED_BOT_AVATAR_SHAPES;
export const SHIPPED_SHAPE_KEYS = SHIPPED_BOT_AVATAR_SHAPE_KEYS;
const VIEWBOX = SHIPPED_BOT_AVATAR_VIEWBOX;

export const BOT_MASCOT_SHAPES = SHIPPED_SHAPE_KEYS.map(
  (k) => BOT_SHAPES[k] ?? FALLBACK_SHAPE_PATH,
);

const FALLBACK_SHAPE_PATH = BOT_SHAPES.hex ?? "";

export function parseBotAvatar(
  rawColor: string,
  _identity?: string,
): {
  color: string;
  shapeIndex?: number;
  isImage: boolean;
  imageUrl?: string;
} {
  const parsed = parseBotAvatarValue(rawColor);
  if (parsed.kind === "image") {
    return { color: "#F97316", isImage: true, imageUrl: parsed.imageUrl };
  }
  if (parsed.kind === "shape") {
    return { color: parsed.color, shapeIndex: parsed.shapeIndex, isImage: false };
  }
  return { color: parsed.kind === "color" ? parsed.color : rawColor || "#F97316", isImage: false };
}

const AVATAR_HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function defaultBotAvatarValue(rawColor: string): string {
  const parsed = parseBotAvatar(rawColor);
  if (rawColor && !parsed.isImage && AVATAR_HEX.test(parsed.color)) return parsed.color;
  return DEFAULT_BOT_AVATAR_COLOR;
}

export interface BotAvatarProps {
  color: string;
  avatarSet?: BotAvatarSet;
  activity?: LogoAvatarActivity;
  size?: number;
  status?: string;
  identity?: string;
  brandLogo?: boolean;
  motion?: boolean;
  className?: string;
}

export const BotAvatar = memo(function BotAvatar({
  color = "#F97316",
  avatarSet,
  activity,
  size = 36,
  status,
  identity = "",
  brandLogo = false,
  motion = true,
  className,
}: BotAvatarProps) {
  const isWorking = isRunWorking(status);
  const [failedImage, setFailedImage] = useState<string>();

  const parsed = useMemo(() => parseBotAvatar(color, identity), [color, identity]);
  const { imageUrl, shapeIndex } = parsed;
  const avatarColor = parsed.isImage ? DEFAULT_BOT_AVATAR_COLOR : parsed.color;
  const effectiveId = identity || avatarColor || "agent";

  const colorDef = useMemo(
    () => resolvePersonaColorDef(effectiveId, avatarColor),
    [effectiveId, avatarColor],
  );

  const portrait = isIllustratedSet(avatarSet) && parseBotAvatarValue(color).kind === "color";
  const moving = portrait && motion && size >= 32;
  const { ref, visible, reducedMotion } = useAvatarMotionVisibility<HTMLDivElement>(moving);
  if (portrait || (imageUrl && imageUrl !== failedImage)) {
    return (
      <div
        ref={ref}
        className={cn("rakazo-bot-avatar relative shrink-0 select-none", className)}
        data-working={isWorking}
        style={{ width: size, height: size }}
      >
        {portrait ? (
          <Suspense fallback={null}>
            <IllustratedAvatar
              animate={moving && visible && !reducedMotion}
              avatarSet={avatarSet}
              color={color}
              identity={effectiveId}
              size={size}
            />
          </Suspense>
        ) : (
          <div className="rakazo-bot-avatar-picture relative flex h-full w-full items-center justify-center overflow-hidden rounded-full border border-border bg-secondary">
            <img
              src={imageUrl}
              alt=""
              className="h-full w-full object-cover"
              onError={() => setFailedImage(imageUrl)}
            />
          </div>
        )}
        {isWorking ? (
          <svg
            className="rakazo-bot-avatar-ring rakazo-bot-avatar-ring-working absolute pointer-events-none"
            style={{
              inset: -4,
              width: size + 8,
              height: size + 8,
            }}
            viewBox="0 0 48 48"
            fill="none"
            aria-hidden="true"
          >
            <circle
              cx="24"
              cy="24"
              r="22"
              className="stroke-status-working"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeDasharray="45 80"
            />
          </svg>
        ) : null}
      </div>
    );
  }

  if (brandLogo && shapeIndex === undefined) {
    if (activity === undefined) {
      return (
        <LiveBrandAvatar
          identity={effectiveId}
          status={status}
          size={size}
          motion={motion}
          className={className}
        />
      );
    }
    return <BrandAvatar activity={activity} size={size} motion={motion} className={className} />;
  }

  if (shapeIndex === undefined && avatarSet === "rakazo") {
    const Avatar = activity === undefined ? LiveLogoAvatar : LogoAvatar;
    return (
      <Avatar
        // Another bot brings new CSS loops; a fresh avatar joins them to the shared clock.
        key={effectiveId}
        avatarValue={color ? colorDef.hex : undefined}
        identity={effectiveId}
        size={size}
        activity={activity}
        motion={motion}
        status={status}
        className={className}
      />
    );
  }
  if (shapeIndex === undefined) {
    return (
      <OrganicAvatar
        color={colorDef.hex}
        identity={effectiveId}
        size={size}
        motion={motion}
        isWorking={isWorking}
        className={className}
      />
    );
  }

  return (
    <MascotAvatar
      color={colorDef.hex}
      seed={avatarIdentitySeed(effectiveId)}
      body={shippedBotAvatarShapePath(shapeIndex)}
      viewBox={VIEWBOX}
      eyes={SHIPPED_BOT_AVATAR_EYES}
      size={size}
      motion={motion}
      isWorking={isWorking}
      className={cn("rakazo-shape-avatar", className)}
    />
  );
});

function brandAvatarEmotion(activity: LogoAvatarActivity): MascotEmotion {
  if (activity === "error") return "error";
  if (activity === "waiting") return "greeting";
  if (activity === "reading") return "shy";
  if (
    activity === "thinking" ||
    activity === "writing" ||
    activity === "computer" ||
    activity === "working"
  ) {
    return "curious";
  }
  return "idle";
}

function brandAvatarBusy(activity: LogoAvatarActivity): boolean {
  return (
    activity === "thinking" ||
    activity === "reading" ||
    activity === "writing" ||
    activity === "computer" ||
    activity === "working"
  );
}

function BrandAvatar({
  activity,
  size,
  motion,
  className,
}: {
  activity: LogoAvatarActivity;
  size: number;
  motion: boolean;
  className?: string;
}) {
  const moving = motion && size >= 24;
  return (
    <span
      className={cn(
        "rakazo-bot-avatar relative inline-flex shrink-0 items-center justify-center select-none",
        className,
      )}
      data-working={brandAvatarBusy(activity)}
      data-brand-logo="true"
      data-activity={activity}
      data-motion={moving}
      style={{ width: size, height: size }}
    >
      <JeenoraEmblem size={size} emotion={brandAvatarEmotion(activity)} />
    </span>
  );
}

function LiveBrandAvatar({
  identity,
  status,
  size,
  motion,
  className,
}: {
  identity: string;
  status?: string;
  size: number;
  motion: boolean;
  className?: string;
}) {
  const activity = useBotAvatarActivity(identity, status);
  return (
    <BrandAvatar
      activity={activity === "idle" ? logoAvatarStatusActivity(status) : activity}
      size={size}
      motion={motion}
      className={className}
    />
  );
}

/** Only live Rakazo consumers subscribe to public activity updates. */
function LiveLogoAvatar({
  status,
  ...props
}: ComponentProps<typeof LogoAvatar> & { status?: string }) {
  const activity = useBotAvatarActivity(props.identity ?? "", status);
  return <LogoAvatar {...props} activity={activity} />;
}

function OrganicAvatar({
  color,
  identity,
  className,
  ...props
}: {
  color: string;
  identity?: string;
  size: number;
  motion?: boolean;
  isWorking: boolean;
  className?: string;
}) {
  const seed = avatarIdentitySeed(identity || color || DEFAULT_BOT_AVATAR_COLOR);
  return (
    <MascotAvatar
      {...props}
      color={color}
      seed={seed}
      body={organicAvatarPath(seed)}
      morph={organicAvatarPath(seed, 0.42)}
      viewBox={ORGANIC_AVATAR_VIEWBOX}
      eyes={ORGANIC_AVATAR_EYES}
      eyeTilt={organicAvatarEyeTilt(seed)}
      className={cn("rakazo-organic-avatar", className)}
    />
  );
}

/** A body with bar eyes that moves while its bot works; the seed picks the motion. */
function MascotAvatar({
  color,
  seed,
  body,
  morph,
  viewBox,
  eyes,
  eyeTilt = 0,
  size,
  motion = true,
  isWorking,
  className,
}: {
  color: string;
  seed: number;
  body: string;
  morph?: string;
  viewBox: string;
  eyes: AvatarEyes;
  eyeTilt?: number;
  size: number;
  motion?: boolean;
  isWorking: boolean;
  className?: string;
}) {
  const { ref, visible, reducedMotion } = useAvatarMotionVisibility(motion);
  const canMove = motion && !reducedMotion && size >= 24;
  // Like the logo set: an avatar too small to read as a face stays still.
  useAvatarGaze(ref, canMove && !isWorking && visible, viewBoxWidth(viewBox));
  const morphMs = 6800 + (seed % 24) * 140;
  // The CSS loops take their timing from the shape family alone; this offset keeps two
  // different bots of one family from moving in unison while copies of one bot still match.
  const phaseMs = avatarPhaseMs(seed);
  useLayoutEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    // Every copy of a bot's avatar moves together, however long each has been on screen.
    syncAvatarAnimations(svg, phaseMs);
    // jsdom has no SMIL clock, so these are optional.
    if (!visible || !motion) {
      svg.pauseAnimations?.();
      return;
    }
    svg.unpauseAnimations?.();
    svg.setCurrentTime?.(((avatarSharedTimeMs() + phaseMs) % morphMs) / 1000);
  }, [ref, visible, motion, isWorking, reducedMotion, morphMs, phaseMs]);
  const eyeOrigin = `${(eyes.leftCx + eyes.rightCx) / 2}px ${eyes.cy}px`;
  const unit = viewBoxWidth(viewBox) / viewBoxWidth(ORGANIC_AVATAR_VIEWBOX);
  const animateMorph = (mode: "idle" | "working") =>
    morph && motion && !reducedMotion && mode === "working" && isWorking ? (
      <animate
        attributeName="d"
        values={`${body};${morph};${body}`}
        dur={`${morphMs}ms`}
        repeatCount="indefinite"
      />
    ) : null;

  return (
    <svg
      ref={ref}
      viewBox={viewBox}
      aria-hidden="true"
      className={cn("rakazo-mascot-avatar overflow-visible select-none", className)}
      data-working={isWorking}
      data-motion={canMove}
      data-paused={!visible}
      data-shape-family={seed % 10}
      data-eye-pattern={seed % 4}
      // Inline size so a parent's icon sizing (Button sizes bare SVGs) cannot shrink it.
      style={
        {
          width: size,
          height: size,
          flex: "none",
          "--rakazo-mascot-unit": `${unit}px`,
          "--rakazo-blink-delay": `${-((seed % 17) * 420)}ms`,
        } as CSSProperties
      }
    >
      {(["idle", "working"] as const).map((mode) => (
        <path
          key={mode}
          className={`rakazo-mascot-avatar-body rakazo-mascot-avatar-body-${mode}`}
          data-avatar-gaze={mode === "idle" ? "head" : undefined}
          d={body}
          fill={color}
          style={{ "--rakazo-mascot-path": `path("${body}")` } as CSSProperties}
        >
          {/* Only a working body morphs, on the svg clock the effect above sets. */}
          {animateMorph(mode)}
        </path>
      ))}
      <g
        className="rakazo-mascot-avatar-gaze"
        data-avatar-gaze="eyes"
        style={{ transformOrigin: eyeOrigin }}
      >
        <g transform={`rotate(${eyeTilt})`}>
          {(["idle", "working"] as const).map((mode) => (
            <g
              key={mode}
              className={`rakazo-mascot-avatar-eyes rakazo-mascot-avatar-eyes-${mode} ${eyeFill(color)}`}
              style={{ transformOrigin: eyeOrigin }}
            >
              {mode === "idle" ? (
                <g className="rakazo-mascot-eye-awake" style={{ transformOrigin: eyeOrigin }}>
                  <BarEyes eyes={eyes} />
                </g>
              ) : (
                <BarEyes eyes={eyes} />
              )}
            </g>
          ))}
        </g>
      </g>
    </svg>
  );
}

function viewBoxWidth(viewBox: string): number {
  return Number(viewBox.split(" ")[2]);
}

export function BarEyes({ eyes }: { eyes: AvatarEyes }) {
  return avatarEyeRects(eyes).map((rect) => <rect key={rect.x} {...rect} />);
}

/** Eyes are cut-outs in the page color unless the body is nearly white or black. */
export function eyeFill(bodyHex: string): string {
  const tone = botEyeTone(bodyHex);
  if (tone === "dark") return "fill-foreground dark:fill-background";
  if (tone === "light") return "fill-background dark:fill-foreground";
  return "fill-background";
}

export type MascotEmotion =
  | "idle"
  | "leaping"
  | "growing"
  | "cool"
  | "greeting"
  | "curious"
  | "shy"
  | "celebrating"
  | "error"
  | "annoyed"
  | "dizzy";

export function JeenoraEmblem({
  size = 44,
  greeting = false,
  emotion,
  className,
}: {
  size?: number;
  greeting?: boolean;
  emotion?: MascotEmotion;
  className?: string;
}) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const resolvedEmotion: MascotEmotion = emotion ?? (greeting ? "greeting" : "idle");
  const isLeaping = resolvedEmotion === "leaping";
  const isGrowing = resolvedEmotion === "growing";
  const isCool = resolvedEmotion === "cool";
  const isShy = resolvedEmotion === "shy";
  const isCelebrating = resolvedEmotion === "celebrating";
  const isError = resolvedEmotion === "error";
  const isAnnoyed = resolvedEmotion === "annoyed";
  const isDizzy = resolvedEmotion === "dizzy";
  const isGreeting = resolvedEmotion === "greeting";
  const isCurious = resolvedEmotion === "curious";
  const isHappySmile = isCelebrating || isGreeting;
  const isCoolSmirk = isCool || isGrowing;

  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      data-greeting={isGreeting ? "true" : undefined}
      data-emotion={resolvedEmotion}
      className={cn("jeenora-emblem shrink-0 overflow-visible", className)}
      style={{
        filter: isError
          ? "drop-shadow(0 3px 8px rgba(239, 68, 68, 0.48))"
          : isCelebrating
            ? "drop-shadow(0 4px 12px rgba(255, 132, 82, 0.62))"
            : "drop-shadow(0 2px 6px rgba(255, 108, 82, 0.45))",
      }}
    >
      <defs>
        <radialGradient id={`jeenora-aura-${id}`} cx="50%" cy="52%" r="50%">
          <stop
            offset="52%"
            stopColor={isError || isAnnoyed ? "#F43F5E" : isDizzy ? "#F59E0B" : "#FF7A5F"}
            stopOpacity="0.42"
          />
          <stop
            offset="100%"
            stopColor={isError || isAnnoyed ? "#F43F5E" : isDizzy ? "#F59E0B" : "#FF7A5F"}
            stopOpacity="0"
          />
        </radialGradient>
        <radialGradient id={`jeenora-body-${id}`} cx="40%" cy="30%" r="72%" fx="36%" fy="26%">
          <stop offset="0%" stopColor="#FFC7B2" />
          <stop offset="35%" stopColor="#FF967C" />
          <stop offset="76%" stopColor="#FF6B53" />
          <stop offset="100%" stopColor="#E64A38" />
        </radialGradient>
        <radialGradient id={`jeenora-limb-${id}`} cx="36%" cy="30%" r="72%">
          <stop offset="0%" stopColor="#FFAC94" />
          <stop offset="65%" stopColor="#FF745B" />
          <stop offset="100%" stopColor="#DE4634" />
        </radialGradient>
        <linearGradient id={`jeenora-antenna-${id}`} x1="50%" y1="0%" x2="50%" y2="100%">
          <stop offset="0%" stopColor="#FFB098" />
          <stop offset="100%" stopColor="#FF6B53" />
        </linearGradient>
      </defs>
      <circle cx="50" cy="52" r="46" fill={`url(#jeenora-aura-${id})`} />
      {isCelebrating || isGrowing ? (
        <g className="jeenora-emblem-sparkles">
          <path d="M16 24 L18 19 L20 24 L25 26 L20 28 L18 33 L16 28 L11 26 Z" fill="#FDE047" />
          <path
            d="M82 22 L83.5 18 L85 22 L89 23.5 L85 25 L83.5 29 L82 25 L78 23.5 Z"
            fill="#FDBA74"
          />
          <circle cx="24" cy="76" r="2.3" fill="#FDE047" />
          <circle cx="79" cy="74" r="2" fill="#FDA4AF" />
        </g>
      ) : null}
      {isAnnoyed ? (
        <g
          className="jeenora-emblem-anger"
          stroke="#FB7185"
          strokeWidth="2.4"
          strokeLinecap="round"
        >
          <path d="M77 16 Q81 20 77 24" />
          <path d="M85 16 Q81 20 85 24" />
          <path d="M75 20 H87" opacity="0" />
          <path d="M74 17 L77.5 19.5 L74 22" />
          <path d="M88 17 L84.5 19.5 L88 22" />
        </g>
      ) : null}
      {isDizzy ? (
        <g className="jeenora-emblem-dizzy-stars" style={{ transformOrigin: "50px 18px" }}>
          <path
            d="M22 14 L23.6 10.5 L25.2 14 L28.7 15.6 L25.2 17.2 L23.6 20.7 L22 17.2 L18.5 15.6 Z"
            fill="#FDE047"
          />
          <path
            d="M50 7 L51.4 3.8 L52.8 7 L56 8.4 L52.8 9.8 L51.4 13 L50 9.8 L46.8 8.4 Z"
            fill="#FDBA74"
          />
          <path
            d="M77 14 L78.6 10.5 L80.2 14 L83.7 15.6 L80.2 17.2 L78.6 20.7 L77 17.2 L73.5 15.6 Z"
            fill="#FDE047"
          />
        </g>
      ) : null}
      <g className="jeenora-emblem-rig" style={{ transformOrigin: "50px 58px" }}>
        {/* Antennae */}
        <g className="jeenora-emblem-antennae" style={{ transformOrigin: "50px 27px" }}>
          <g className="jeenora-emblem-antenna-left" style={{ transformOrigin: "39px 27px" }}>
            <path
              d="M39 27C37 19 33 16 28 16.5"
              stroke={`url(#jeenora-antenna-${id})`}
              strokeWidth="5.4"
              strokeLinecap="round"
            />
          </g>
          <g className="jeenora-emblem-antenna-right" style={{ transformOrigin: "61px 27px" }}>
            <path
              d="M61 27C63 19 67 16 72 16.5"
              stroke={`url(#jeenora-antenna-${id})`}
              strokeWidth="5.4"
              strokeLinecap="round"
            />
          </g>
        </g>
        {/* Feet */}
        <g className="jeenora-emblem-foot-left" style={{ transformOrigin: "40.5px 73px" }}>
          <ellipse cx="40.5" cy="79.5" rx="6.2" ry="7" fill={`url(#jeenora-limb-${id})`} />
        </g>
        <g className="jeenora-emblem-foot-right" style={{ transformOrigin: "59.5px 73px" }}>
          <ellipse cx="59.5" cy="79.5" rx="6.2" ry="7" fill={`url(#jeenora-limb-${id})`} />
        </g>
        {/* Body */}
        <ellipse cx="50" cy="52" rx="30.5" ry="28.5" fill={`url(#jeenora-body-${id})`} />
        {/* Glossy crown highlight & dot */}
        <path
          d="M31.5 34.5C35.5 30 41.5 27.5 47.5 27.5"
          stroke="#FFFFFF"
          strokeOpacity="0.72"
          strokeWidth="4.2"
          strokeLinecap="round"
        />
        <circle cx="28.2" cy="39.2" r="1.9" fill="#FFFFFF" fillOpacity="0.68" />
        {/* Expressive eyes */}
        {isDizzy ? (
          <g stroke="#23100C" strokeWidth="2.1" strokeLinecap="round" fill="none">
            <g className="jeenora-emblem-spiral-left" style={{ transformOrigin: "40px 51px" }}>
              <path d="M40 51 C40 49.4, 42 49.4, 42 51 C42 53.2, 37.8 53.4, 37.8 50.8 C37.8 47.6, 44 47.4, 44.2 51.2" />
            </g>
            <g className="jeenora-emblem-spiral-right" style={{ transformOrigin: "60px 51px" }}>
              <path d="M60 51 C60 49.4, 62 49.4, 62 51 C62 53.2, 57.8 53.4, 57.8 50.8 C57.8 47.6, 64 47.4, 64.2 51.2" />
            </g>
          </g>
        ) : isAnnoyed ? (
          <g stroke="#23100C" strokeLinecap="round">
            <path d="M35 45 L44.5 48.2" strokeWidth="2.6" />
            <path d="M65 45 L55.5 48.2" strokeWidth="2.6" />
            <ellipse cx="40.2" cy="52.2" rx="3.8" ry="2.2" fill="#23100C" stroke="none" />
            <ellipse cx="59.8" cy="52.2" rx="3.8" ry="2.2" fill="#23100C" stroke="none" />
          </g>
        ) : isError ? (
          <g stroke="#23100C" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M36.5 47.5 L43 51 L36.5 54.5" />
            <path d="M63.5 47.5 L57 51 L63.5 54.5" />
          </g>
        ) : isCelebrating ? (
          <g stroke="#23100C" strokeWidth="2.8" strokeLinecap="round">
            <path d="M35.5 52 C37.5 47.5, 42.5 47.5, 44.5 52" />
            <path d="M55.5 52 C57.5 47.5, 62.5 47.5, 64.5 52" />
          </g>
        ) : isShy ? (
          <g stroke="#23100C" strokeWidth="2.6" strokeLinecap="round">
            <path d="M36 52 C38 49, 42.4 49, 44.4 52" />
            <path d="M55.6 52 C57.6 49, 62 49, 64 52" />
          </g>
        ) : isCoolSmirk ? (
          <g>
            {/* Brief 1-second playful wink + gleaming open eye */}
            <circle cx="40.2" cy="51.2" r="4.3" fill="#23100C" />
            <circle cx="38.8" cy="49.7" r="1.5" fill="#FFFFFF" />
            <path
              d="M55.6 51.4 C57.6 48.2, 62 48.2, 64 51.4"
              stroke="#23100C"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
          </g>
        ) : (
          <g
            className="jeenora-emblem-eyes"
            style={{
              transformOrigin: "50px 51.2px",
              transform: isCurious ? "translateY(1.6px)" : undefined,
            }}
          >
            <circle cx="40.2" cy="51.2" r="4.3" fill="#23100C" />
            <circle cx="38.8" cy="49.7" r="1.5" fill="#FFFFFF" />
            <circle cx="59.8" cy="51.2" r="4.3" fill="#23100C" />
            <circle cx="58.4" cy="49.7" r="1.5" fill="#FFFFFF" />
          </g>
        )}
        {/* Mouth */}
        {isDizzy || isError ? (
          <path
            d="M44.5 58.2 Q47.2 55 50 58.2 Q52.8 55 55.5 58.2"
            stroke="#23100C"
            strokeWidth="2.3"
            strokeLinecap="round"
            fill="none"
          />
        ) : isAnnoyed ? (
          <path
            d="M45 58.5 Q50 53.5 55 58.5"
            stroke="#23100C"
            strokeWidth="2.4"
            strokeLinecap="round"
            fill="none"
          />
        ) : isCoolSmirk ? (
          <path
            d="M45 54.4 Q50 58.6 55 54.4"
            stroke="#23100C"
            strokeWidth="2.5"
            strokeLinecap="round"
            fill="none"
          />
        ) : isHappySmile ? (
          <g>
            <path d="M44.8 54 Q50 62.2 55.2 54 Z" fill="#23100C" />
            <ellipse cx="50" cy="57.4" rx="2.6" ry="1.3" fill="#FF8A7A" />
          </g>
        ) : isLeaping ? (
          <path
            d="M45.5 53.5 Q50 58.2 54.5 53.5"
            stroke="#23100C"
            strokeWidth="2.5"
            strokeLinecap="round"
            fill="none"
          />
        ) : isShy ? (
          <circle cx="50" cy="56.2" r="2.1" fill="#23100C" />
        ) : (
          <path
            d="M46.6 53.6C48 56.2 52 56.2 53.4 53.6"
            stroke="#23100C"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        )}
        {/* Rosy blush marks */}
        <path
          d="M31.5 58.2L33.6 55.8M34.8 59L36.9 56.6"
          stroke="#E6392E"
          strokeOpacity={isShy || isError || isAnnoyed ? "0.95" : "0.72"}
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        <path
          d="M63.1 59L65.2 56.6M66.4 58.2L68.5 55.8"
          stroke="#E6392E"
          strokeOpacity={isShy || isError || isAnnoyed ? "0.95" : "0.72"}
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        {/* Chubby 3D arms (placed after face so they cover eyes playfully when shy!) */}
        <g className="jeenora-emblem-arm-left" style={{ transformOrigin: "28px 54.5px" }}>
          <circle cx="20.5" cy="54.5" r="7.2" fill={`url(#jeenora-limb-${id})`} />
        </g>
        <g className="jeenora-emblem-arm-right" style={{ transformOrigin: "72px 54.5px" }}>
          <circle cx="79.5" cy="54.5" r="7.2" fill={`url(#jeenora-limb-${id})`} />
        </g>
      </g>
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <JeenoraEmblem size={44} />
      {/* off-scale: wordmark sized to the 44px logo mark */}
      <span className="font-[Aeonik,ui-sans-serif] text-[28px] tracking-tight text-foreground">
        testing
      </span>
    </div>
  );
}
