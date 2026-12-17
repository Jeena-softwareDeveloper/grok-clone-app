import { useLingui } from "@lingui/react/macro";
import { useTimeout } from "@rakazo/chat-ui/hooks";
import type { AuthMode } from "@rakazo/core";
import type { MascotEmotion } from "@rakazo/ui-web";
import { JeenoraEmblem } from "@rakazo/ui-web";
import { cn } from "@rakazo/ui-web/lib/utils";
import { useRef, useState } from "react";
import { useEventListener } from "../../lib/use-event-listener";

interface MascotPosition {
  x: number;
  y: number;
}

const DRAG_THRESHOLD_PX = 6;

function clampMascotPosition(x: number, y: number, size: number): MascotPosition {
  if (typeof window === "undefined") return { x, y };
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const sidePad = Math.max(size / 2 + 16, 84);
  const topPad = Math.max(size / 2 + 84, 152);
  const bottomPad = size / 2 + 28;
  const minX = Math.min(vw / 2, sidePad);
  const maxX = Math.max(minX, vw - sidePad);
  const minY = Math.min(vh / 2, topPad);
  const maxY = Math.max(minY, vh - bottomPad);
  return {
    x: Math.min(Math.max(x, minX), maxX),
    y: Math.min(Math.max(y, minY), maxY),
  };
}

interface TalkingMascotProps {
  emotion?: MascotEmotion;
  message?: string | null;
  size?: number;
  introKey?: string;
  reactionKey?: string | number;
  interactive?: boolean;
  className?: string;
}

/**
 * Interactive 2030-grade talking mascot companion:
 * - Leaps elastically onto the stage, smoothly grows with a 1-second "Cooool..." wink,
 *   then returns to normal eyes and delivers the contextual auth prompt.
 * - Keeps talking naturally with testing AI intros & features when staying idle on the page.
 * - Keeps arms, feet, and antennae continuously alive.
 * - Escalates repeated rapid pokes (3+) into a dizzy head-spin + playful scolding.
 */
export function TalkingMascot({
  emotion = "idle",
  message,
  size = 140,
  introKey,
  reactionKey,
  interactive = true,
  className,
}: TalkingMascotProps) {
  const { t } = useLingui();
  const [tapCount, setTapCount] = useState(0);
  const [pokeCombo, setPokeCombo] = useState(0);
  const [idleBeat, setIdleBeat] = useState(0);
  const [placedPos, setPlacedPos] = useState<MascotPosition | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [justDropped, setJustDropped] = useState(false);
  const [dropAck, setDropAck] = useState(false);
  const [dropCount, setDropCount] = useState(0);
  const dragSessionRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    grabDx: number;
    grabDy: number;
    hasDragged: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const [introState, setIntroState] = useState<{
    key: string | undefined;
    phase: "leaping" | "growing" | "prompting";
  }>(() => ({ key: introKey, phase: introKey ? "leaping" : "prompting" }));

  if (introState.key !== introKey) {
    setIntroState({ key: introKey, phase: introKey ? "leaping" : "prompting" });
    setIdleBeat(0);
    setPlacedPos(null);
    setIsDragging(false);
    setJustDropped(false);
    setDropAck(false);
    dragSessionRef.current = null;
  }

  useTimeout(
    () =>
      setIntroState((current) =>
        current.phase === "leaping" ? { ...current, phase: "growing" } : current,
      ),
    introKey && introState.phase === "leaping" ? 820 : null,
    introKey,
  );
  // Keep the playful "Cooool..." wink for just ~1 second, then return to normal eyes.
  useTimeout(
    () =>
      setIntroState((current) =>
        current.phase === "growing" ? { ...current, phase: "prompting" } : current,
      ),
    introKey && introState.phase === "growing" ? 1000 : null,
    introKey,
  );

  // Calm down automatically after ~2.8s without pokes.
  useTimeout(() => setPokeCombo(0), pokeCombo > 0 ? 2800 : null, tapCount);

  // Clear landing bounce and settle remark after drop.
  useTimeout(() => setJustDropped(false), justDropped ? 720 : null, dropCount);
  useTimeout(() => setDropAck(false), dropAck ? 2200 : null, dropCount);

  // Keep a dropped mascot clamped inside viewport bounds when window resizes.
  useEventListener(typeof window === "undefined" ? null : window, "resize", () => {
    setPlacedPos((current) => (current ? clampMascotPosition(current.x, current.y, size) : null));
  });

  const isPassive = emotion === "idle" && pokeCombo === 0 && !isDragging && !dropAck;
  const idleChatReady = isPassive && (!introKey || introState.phase === "prompting");

  if (!idleChatReady && idleBeat !== 0) {
    setIdleBeat(0);
  }

  // Rotate idle conversation & testing AI feature highlights when staying on the page.
  useTimeout(
    () => setIdleBeat((beat) => beat + 1),
    interactive && idleChatReady ? 5000 : null,
    `${introKey ?? ""}-${idleBeat}-${reactionKey ?? ""}-${dropCount}`,
  );

  const happyQuips = [t`Wheee! Ready when you are!`, t`Boing! Looking sharp today!`];
  const dizzyQuips = [
    t`Hey! Thala suthudhu, stop clicking so fast!`,
    t`Whoa! Everything is spinning, slow down!`,
    t`Stop poking me! Type your details before I fall over!`,
  ];
  const idleChatter: Array<{ emotion: MascotEmotion; text: string }> = [
    { emotion: "greeting", text: t`I am Jeenora Desk AI, your smart workspace teammate!` },
    { emotion: "curious", text: t`What are you doing? Ready to launch your first AI bot?` },
    { emotion: "idle", text: t`I run scheduled routines, research, and daily tasks for you!` },
    { emotion: "idle", text: t`Connect your email, calendar, docs, and chat apps in one place!` },
    { emotion: "curious", text: t`Every bot gets its own memory, tools, and workspace computer!` },
    { emotion: "idle", text: t`Work seamlessly across web, desktop, and mobile anytime!` },
    { emotion: "curious", text: t`Still hanging out here? Fill in your details and let's start!` },
  ];

  let stage: "leaping" | "growing" | "prompting" | "settled" = "settled";
  let activeEmotion: MascotEmotion = emotion;
  let activeMessage = message;

  if (isDragging) {
    activeEmotion = emotion === "shy" ? "shy" : "curious";
    activeMessage = t`Wheee! Drop me wherever you like!`;
  } else if (dropAck && emotion === "idle") {
    activeEmotion = "greeting";
    activeMessage = t`Comfy spot! Sitting right here!`;
  } else if (pokeCombo > 0) {
    if (pokeCombo >= 3) {
      activeEmotion = "dizzy";
      activeMessage = dizzyQuips[(pokeCombo - 3) % dizzyQuips.length] ?? null;
    } else {
      activeEmotion = "celebrating";
      activeMessage = happyQuips[(pokeCombo - 1) % happyQuips.length] ?? null;
    }
  } else if (isPassive && introKey && introState.phase !== "prompting") {
    stage = introState.phase;
    if (introState.phase === "leaping") {
      activeEmotion = "leaping";
      activeMessage = null;
    } else {
      activeEmotion = "growing";
      activeMessage = t`Cooool...`;
    }
  } else if (idleChatReady) {
    stage = introKey ? "prompting" : "settled";
    const cycleSize = idleChatter.length + (message ? 1 : 0);
    const slot = idleBeat % cycleSize;
    if (message && slot === 0) {
      activeEmotion = "idle";
      activeMessage = message;
    } else {
      const entry = idleChatter[message ? slot - 1 : slot];
      if (entry) {
        activeEmotion = entry.emotion;
        activeMessage = entry.text;
      }
    }
  }

  const animKey = `${activeEmotion}-${reactionKey ?? ""}-${tapCount}`;

  function triggerBounce() {
    if (!interactive) return;
    // Skip remaining arrival sequence so clicks never replay "Cooool..."
    if (introState.phase !== "prompting") {
      setIntroState((current) => ({ ...current, phase: "prompting" }));
    }
    setDropAck(false);
    setTapCount((count) => count + 1);
    setPokeCombo((combo) => combo + 1);
  }

  function handlePointerDown(event: React.PointerEvent<HTMLButtonElement>) {
    if (!interactive) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    suppressClickRef.current = false;
    const rect = event.currentTarget.getBoundingClientRect();
    const cx = rect.width > 0 ? rect.left + rect.width / 2 : event.clientX;
    const cy = rect.height > 0 ? rect.top + rect.height / 2 : event.clientY;
    dragSessionRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      grabDx: event.clientX - cx,
      grabDy: event.clientY - cy,
      hasDragged: false,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function handlePointerMove(event: React.PointerEvent<HTMLButtonElement>) {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    if (!session.hasDragged) {
      const distance = Math.hypot(event.clientX - session.startX, event.clientY - session.startY);
      if (distance <= DRAG_THRESHOLD_PX) return;
      session.hasDragged = true;
      setIsDragging(true);
      setJustDropped(false);
      setDropAck(false);
      if (introState.phase !== "prompting") {
        setIntroState((current) => ({ ...current, phase: "prompting" }));
      }
    }
    setPlacedPos(
      clampMascotPosition(event.clientX - session.grabDx, event.clientY - session.grabDy, size),
    );
  }

  function finishDrag(event: React.PointerEvent<HTMLButtonElement>, cancelled: boolean) {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    dragSessionRef.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    }
    if (!session.hasDragged) return;
    suppressClickRef.current = true;
    setIsDragging(false);
    if (!cancelled) {
      setDropCount((count) => count + 1);
      setJustDropped(true);
      setDropAck(true);
    }
  }

  function handleClick() {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    triggerBounce();
  }

  const mascotBody = (
    <div key={animKey} className="relative flex items-center justify-center">
      <span
        aria-hidden="true"
        className="jeenora-companion-glow pointer-events-none absolute inset-0 rounded-full"
      />
      <JeenoraEmblem size={size} emotion={activeEmotion} />
    </div>
  );

  return (
    <div
      data-emotion={activeEmotion}
      data-stage={stage}
      data-dragging={isDragging ? "true" : undefined}
      data-dropped={justDropped ? "true" : undefined}
      className={cn(
        "jeenora-companion pointer-events-none relative flex w-full flex-col items-center select-none",
        className,
      )}
    >
      <div
        className={cn(
          "jeenora-companion-mover pointer-events-none relative flex flex-col items-center",
          placedPos ? "fixed z-40 -translate-x-1/2 -translate-y-1/2" : "",
        )}
        style={placedPos ? { left: placedPos.x, top: placedPos.y } : undefined}
      >
        <div className="pointer-events-none absolute bottom-full left-1/2 mb-3 flex min-h-10 w-max max-w-[320px] -translate-x-1/2 items-end justify-center">
          {activeMessage ? (
            <div
              key={`${activeEmotion}:${activeMessage}`}
              data-emotion={activeEmotion}
              role="status"
              aria-live="polite"
              className="jeenora-talking-bubble pointer-events-none relative max-w-[320px] rounded-2xl border border-border bg-card px-4 py-2 text-center text-body-sm font-medium text-card-foreground shadow-lg transition-colors"
            >
              <span>{activeMessage}</span>
              <span
                aria-hidden="true"
                className="jeenora-talking-bubble-tail absolute -bottom-1.5 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rotate-45 border-r border-b border-border bg-card"
              />
            </div>
          ) : null}
        </div>
        {interactive ? (
          <button
            type="button"
            aria-label={t`Tap or drag mascot`}
            onClick={handleClick}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={(event) => finishDrag(event, false)}
            onPointerCancel={(event) => finishDrag(event, true)}
            className={cn(
              "group pointer-events-auto relative flex touch-none flex-col items-center rounded-full p-1 outline-none transition-transform focus-visible:ring-2 focus-visible:ring-ring",
              isDragging ? "cursor-grabbing" : "cursor-grab active:scale-95",
            )}
          >
            {mascotBody}
            <span
              aria-hidden="true"
              className="jeenora-companion-shadow mt-1 block h-2.5 rounded-full"
              style={{ width: Math.round(size * 0.56) }}
            />
          </button>
        ) : (
          <div className="relative flex cursor-default flex-col items-center rounded-full p-1">
            {mascotBody}
            <span
              aria-hidden="true"
              className="jeenora-companion-shadow mt-1 block h-2.5 rounded-full"
              style={{ width: Math.round(size * 0.56) }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

/** Maps auth form state to mascot emotion and speech bubble prompt. */
export function resolveAuthMascot({
  mode,
  pending,
  sent,
  firstAccountCreated,
  error,
  focusedField,
  firstName,
  hasDetails,
  t,
}: {
  mode: AuthMode;
  pending: boolean;
  sent: boolean;
  firstAccountCreated: boolean;
  error: string | null;
  focusedField: "name" | "email" | "password" | "code" | null;
  firstName: string;
  hasDetails: boolean;
  t: ReturnType<typeof useLingui>["t"];
}): { emotion: MascotEmotion; message: string } {
  if (pending) {
    return {
      emotion: "celebrating",
      message:
        mode === "up" ? t`Yay! Creating your workspace...` : t`Welcome back! Opening your desk...`,
    };
  }
  if (sent) {
    return { emotion: "celebrating", message: t`Check your inbox! Almost there!` };
  }
  if (firstAccountCreated) {
    return { emotion: "celebrating", message: t`Account ready! Sign in to begin!` };
  }
  if (error) {
    const lower = error.toLowerCase();
    return {
      emotion: "error",
      message:
        lower.includes("password") || lower.includes("credential") || lower.includes("invalid")
          ? t`Oops! Check that password and try again.`
          : t`Hmm, let's fix that and try again!`,
    };
  }
  if (focusedField === "password") {
    return {
      emotion: "shy",
      message:
        mode === "up"
          ? t`Eyes closed! Pick a strong secret.`
          : t`Eyes closed! Your password is safe.`,
    };
  }
  if (focusedField === "name" || focusedField === "email") {
    if (mode === "up" && firstName) {
      return { emotion: "curious", message: t`Nice to meet you, ${firstName}!` };
    }
    return {
      emotion: "curious",
      message: mode === "in" ? t`Looking good! Keep going.` : t`Tell me a bit about you!`,
    };
  }
  if (focusedField === "code") {
    return { emotion: "curious", message: t`Pop in the code from your email!` };
  }
  if (mode === "up") {
    return {
      emotion: "idle",
      message: hasDetails
        ? t`Ready when you are! Tap Create account.`
        : t`Enter your details to sign up!`,
    };
  }
  if (mode === "forgot") {
    return { emotion: "idle", message: t`Enter your email to reset!` };
  }
  return {
    emotion: "idle",
    message: hasDetails ? t`Tap Sign in whenever you're ready!` : t`Enter username and password!`,
  };
}

/** Maps password-reset screen state to mascot emotion and speech bubble copy. */
export function resolveResetMascot({
  complete,
  pending,
  error,
  passwordFocused,
  t,
}: {
  complete: boolean;
  pending: boolean;
  error: string | null;
  passwordFocused: boolean;
  t: ReturnType<typeof useLingui>["t"];
}): { emotion: MascotEmotion; message: string } {
  if (complete) return { emotion: "celebrating", message: t`All set! Your password is updated!` };
  if (pending) return { emotion: "celebrating", message: t`Saving your new password...` };
  if (error) return { emotion: "error", message: t`Oops! Let's check that and try again.` };
  if (passwordFocused) {
    return { emotion: "shy", message: t`Eyes closed! Your new password is safe.` };
  }
  return { emotion: "idle", message: t`Pick a strong new password!` };
}
