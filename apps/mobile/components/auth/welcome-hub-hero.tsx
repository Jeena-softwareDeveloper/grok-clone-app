import { useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import type {
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollViewInstance,
  ViewStyle,
} from "react-native";
import { Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Path } from "react-native-svg";
import { useMobileTokens, useResolvedAppearance } from "../../lib/native/native";
import { JeenoraEmblem } from "../bots/jeenora-emblem";
import { JEENORA_MASCOT_PALETTE as MASCOT } from "./mascot-palette";

const HERO_WIDTH = 344;
const HERO_HEIGHT = 248;
const HUB_CENTER_X = HERO_WIDTH / 2;
const HUB_CENTER_Y = HERO_HEIGHT / 2;
const OUTER_RING_RADIUS = 68;
const MASCOT_SIZE = 78;

const BADGE_POSITIONS = [
  { key: "chat" as const, x: 4, y: 12, hasDot: true },
  { key: "computer" as const, x: 252, y: 12, hasDot: false },
  { key: "apps" as const, x: 4, y: 158, hasDot: false },
  { key: "voice" as const, x: 252, y: 158, hasDot: false },
] as const;

const FLOW_LINES = [
  { key: "chat" as const, x1: 92, y1: 52, x2: 132, y2: 90, delay: 0 },
  { key: "computer" as const, x1: 252, y1: 52, x2: 212, y2: 90, delay: 480 },
  { key: "apps" as const, x1: 92, y1: 180, x2: 126, y2: 130, delay: 960 },
  { key: "voice" as const, x1: 252, y1: 180, x2: 218, y2: 130, delay: 1440 },
] as const;

const FILL_ABS: ViewStyle = {
  position: "absolute",
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
};

/**
 * Welcome hub graphic and 3-slide feature carousel for the mobile sign-in chooser,
 * featuring the transparent animated Jeenora Desk mascot and live flow pulses.
 */
export function WelcomeHubHero() {
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const scheme = useResolvedAppearance();
  const dark = scheme === "dark";
  const tileBorder = dark ? tokens.glassStroke : tokens.border;
  const { width, height } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const compact = height < 720;
  const contentWidth = Math.max(260, (width >= 640 ? 440 : width) - (width >= 640 ? 48 : 40));
  const heroScale = Math.min(
    1,
    contentWidth / HERO_WIDTH,
    compact ? 0.84 : height < 780 ? 0.92 : 1,
  );
  const scaledHeroWidth = Math.round(HERO_WIDTH * heroScale);
  const scaledHeroHeight = Math.round(HERO_HEIGHT * heroScale);
  const slideWidth = contentWidth;
  const [activeSlide, setActiveSlide] = useState(0);
  const carouselRef = useRef<ScrollViewInstance>(null);

  const badgeMeta = {
    chat: { label: t`Chat & Tasks`, accent: tokens.success },
    computer: { label: t`Cloud PC`, accent: tokens.primary },
    apps: { label: t`Apps & Tools`, accent: tokens.warning },
    voice: { label: t`Voice & Calls`, accent: MASCOT.bodyDeep },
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

  const handleMomentumScrollEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const offsetX = event.nativeEvent.contentOffset.x;
    const index = Math.round(offsetX / slideWidth);
    setActiveSlide(Math.max(0, Math.min(slides.length - 1, index)));
  };

  return (
    <View style={{ alignItems: "center", width: "100%" }}>
      <View
        style={{
          width: scaledHeroWidth,
          height: scaledHeroHeight,
          alignItems: "center",
          justifyContent: "center",
          marginBottom: compact ? 8 : 14,
        }}
      >
        <View
          style={{
            width: HERO_WIDTH,
            height: HERO_HEIGHT,
            alignItems: "center",
            justifyContent: "center",
            transform: [{ scale: heroScale }],
          }}
        >
          <Svg
            width={HERO_WIDTH}
            height={HERO_HEIGHT}
            viewBox={`0 0 ${HERO_WIDTH} ${HERO_HEIGHT}`}
            style={FILL_ABS}
          >
            <Circle
              cx={HUB_CENTER_X}
              cy={HUB_CENTER_Y}
              r={OUTER_RING_RADIUS}
              fill="none"
              stroke={tokens.border}
              strokeWidth={1.25}
              strokeDasharray="4 6"
            />
            {FLOW_LINES.map((line) => (
              <Path
                key={line.key}
                d={`M ${line.x1} ${line.y1} L ${line.x2} ${line.y2}`}
                stroke={badgeMeta[line.key].accent}
                strokeWidth={2}
                strokeDasharray="5 5"
                strokeLinecap="round"
                strokeOpacity={0.55}
              />
            ))}
          </Svg>

          <OrbitingRingDots
            topColor={tokens.success}
            bottomColor={tokens.primary}
            reducedMotion={Boolean(reducedMotion)}
          />

          {FLOW_LINES.map((line) => (
            <FlowPulse
              key={line.key}
              x1={line.x1}
              y1={line.y1}
              x2={line.x2}
              y2={line.y2}
              color={badgeMeta[line.key].accent}
              delay={line.delay}
              reducedMotion={Boolean(reducedMotion)}
            />
          ))}

          {BADGE_POSITIONS.map((badge) => {
            const meta = badgeMeta[badge.key];
            return (
              <View
                key={badge.key}
                style={{
                  position: "absolute",
                  left: badge.x,
                  top: badge.y,
                  width: 88,
                  alignItems: "center",
                }}
              >
                <View
                  style={{
                    width: 46,
                    height: 46,
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: tileBorder,
                    backgroundColor: tokens.popover,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <FeatureIcon kind={badge.key} color={meta.accent} />
                  {badge.hasDot ? (
                    <View
                      style={{
                        position: "absolute",
                        top: -3,
                        right: -3,
                        width: 9,
                        height: 9,
                        borderRadius: 5,
                        backgroundColor: tokens.success,
                        borderWidth: 1.5,
                        borderColor: tokens.background,
                      }}
                    />
                  ) : null}
                </View>
                <View
                  style={{
                    marginTop: 6,
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                    borderRadius: 999,
                    borderWidth: 1,
                    borderColor: tileBorder,
                    backgroundColor: tokens.popover,
                  }}
                >
                  <Text style={{ fontSize: 10.5, fontWeight: "600", color: tokens.foreground }}>
                    {meta.label}
                  </Text>
                </View>
              </View>
            );
          })}

          <View style={{ alignItems: "center", justifyContent: "center", marginTop: 0 }}>
            <LiveHubMascot size={MASCOT_SIZE} reducedMotion={Boolean(reducedMotion)} />
            <Text
              style={{
                marginTop: 4,
                fontSize: 11,
                fontWeight: "800",
                letterSpacing: 0.4,
                color: tokens.foreground,
              }}
            >
              <Text style={{ color: tokens.primary }}>JEENORA</Text>
              {" DESK"}
            </Text>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                marginTop: 2,
              }}
            >
              <View
                style={{
                  width: 5,
                  height: 5,
                  borderRadius: 3,
                  backgroundColor: tokens.success,
                }}
              />
              <Text style={{ fontSize: 10, fontWeight: "700", color: tokens.success }}>24/7</Text>
            </View>
          </View>
        </View>
      </View>

      <ScrollView
        ref={carouselRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={handleMomentumScrollEnd}
        style={{ width: slideWidth, flexGrow: 0 }}
      >
        {slides.map((slide, index) => (
          <View
            key={slide.title}
            style={{ width: slideWidth, alignItems: "center", paddingHorizontal: 12 }}
          >
            <Text
              accessibilityRole={index === activeSlide ? "header" : undefined}
              style={{
                fontSize: compact ? 21 : 24,
                fontWeight: "700",
                textAlign: "center",
                letterSpacing: -0.3,
                color: tokens.foreground,
              }}
            >
              {slide.title}
            </Text>
            <Text
              style={{
                fontSize: compact ? 13.5 : 14.5,
                lineHeight: compact ? 19 : 21,
                textAlign: "center",
                marginTop: compact ? 4 : 6,
                maxWidth: Math.min(310, slideWidth - 16),
                color: tokens.mutedForeground,
              }}
            >
              {slide.subtitle}
            </Text>
          </View>
        ))}
      </ScrollView>

      <View
        accessibilityRole="tablist"
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
          marginTop: compact ? 10 : 14,
        }}
      >
        {slides.map((slide, index) => {
          const active = index === activeSlide;
          return (
            <Pressable
              key={slide.title}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={slide.title}
              onPress={() => {
                setActiveSlide(index);
                carouselRef.current?.scrollTo({ x: index * slideWidth, animated: true });
              }}
              hitSlop={8}
              style={{
                height: 6,
                width: active ? 22 : 6,
                borderRadius: 999,
                backgroundColor: active ? tokens.primary : tokens.border,
              }}
            />
          );
        })}
      </View>
    </View>
  );
}

function LiveHubMascot({ size, reducedMotion }: { size: number; reducedMotion: boolean }) {
  const floatY = useSharedValue(0);
  const eyeScaleY = useSharedValue(1);

  useEffect(() => {
    if (reducedMotion) return;
    floatY.value = withRepeat(
      withSequence(
        withTiming(-3, { duration: 1600, easing: Easing.inOut(Easing.ease) }),
        withTiming(0, { duration: 1600, easing: Easing.inOut(Easing.ease) }),
      ),
      -1,
      false,
    );
    eyeScaleY.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 4200 }),
        withTiming(0.1, { duration: 90, easing: Easing.inOut(Easing.ease) }),
        withTiming(1, { duration: 110, easing: Easing.inOut(Easing.ease) }),
      ),
      -1,
      false,
    );
  }, [eyeScaleY, floatY, reducedMotion]);

  const floatStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: floatY.value }],
  }));
  const eyeStyle = useAnimatedStyle(() => ({
    transform: [{ scaleY: eyeScaleY.value }],
  }));

  const eyeSize = Math.round(size * 0.088);
  const eyeTop = Math.round(size * 0.512 - eyeSize / 2);
  const leftEyeLeft = Math.round(size * 0.402 - eyeSize / 2);
  const rightEyeLeft = Math.round(size * 0.598 - eyeSize / 2);
  const glint = Math.max(2, Math.round(eyeSize * 0.34));

  return (
    <Animated.View style={[{ width: size, height: size }, floatStyle]}>
      <JeenoraEmblem size={size} showEyes={false} />
      <Animated.View
        pointerEvents="none"
        style={[
          {
            position: "absolute",
            left: leftEyeLeft,
            top: eyeTop,
            width: eyeSize,
            height: eyeSize,
            borderRadius: eyeSize / 2,
            backgroundColor: MASCOT.ink,
          },
          eyeStyle,
        ]}
      >
        <View
          style={{
            position: "absolute",
            top: Math.round(eyeSize * 0.16),
            left: Math.round(eyeSize * 0.16),
            width: glint,
            height: glint,
            borderRadius: glint,
            backgroundColor: MASCOT.shine,
          }}
        />
      </Animated.View>
      <Animated.View
        pointerEvents="none"
        style={[
          {
            position: "absolute",
            left: rightEyeLeft,
            top: eyeTop,
            width: eyeSize,
            height: eyeSize,
            borderRadius: eyeSize / 2,
            backgroundColor: MASCOT.ink,
          },
          eyeStyle,
        ]}
      >
        <View
          style={{
            position: "absolute",
            top: Math.round(eyeSize * 0.16),
            left: Math.round(eyeSize * 0.16),
            width: glint,
            height: glint,
            borderRadius: glint,
            backgroundColor: MASCOT.shine,
          }}
        />
      </Animated.View>
    </Animated.View>
  );
}

function FlowPulse({
  x1,
  y1,
  x2,
  y2,
  color,
  delay,
  reducedMotion,
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  delay: number;
  reducedMotion: boolean;
}) {
  const progress = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion) return;
    progress.value = withDelay(
      delay,
      withRepeat(withTiming(1, { duration: 1900, easing: Easing.inOut(Easing.ease) }), -1, false),
    );
  }, [delay, progress, reducedMotion]);

  const pulseStyle = useAnimatedStyle(() => {
    const t = progress.value;
    const opacity = t < 0.15 ? t / 0.15 : t > 0.85 ? (1 - t) / 0.15 : 1;
    const scale = 0.75 + Math.sin(t * Math.PI) * 0.45;
    return {
      opacity,
      transform: [{ translateX: (x2 - x1) * t }, { translateY: (y2 - y1) * t }, { scale }],
    };
  });

  if (reducedMotion) return null;

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: "absolute",
          left: x1 - 4.5,
          top: y1 - 4.5,
          width: 9,
          height: 9,
          borderRadius: 5,
          backgroundColor: color,
          shadowColor: color,
          shadowOpacity: 0.7,
          shadowRadius: 5,
          shadowOffset: { width: 0, height: 0 },
          elevation: 3,
        },
        pulseStyle,
      ]}
    />
  );
}

function OrbitingRingDots({
  topColor,
  bottomColor,
  reducedMotion,
}: {
  topColor: string;
  bottomColor: string;
  reducedMotion: boolean;
}) {
  const spin = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion) return;
    spin.value = withRepeat(withTiming(360, { duration: 16000, easing: Easing.linear }), -1, false);
  }, [reducedMotion, spin]);

  const orbitStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${spin.value}deg` }],
  }));

  const diameter = OUTER_RING_RADIUS * 2;
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: "absolute",
          left: HUB_CENTER_X - OUTER_RING_RADIUS,
          top: HUB_CENTER_Y - OUTER_RING_RADIUS,
          width: diameter,
          height: diameter,
        },
        orbitStyle,
      ]}
    >
      <View
        style={{
          position: "absolute",
          left: OUTER_RING_RADIUS - 4,
          top: -4,
          width: 8,
          height: 8,
          borderRadius: 4,
          backgroundColor: topColor,
        }}
      />
      <View
        style={{
          position: "absolute",
          left: OUTER_RING_RADIUS - 4,
          bottom: -4,
          width: 8,
          height: 8,
          borderRadius: 4,
          backgroundColor: bottomColor,
        }}
      />
    </Animated.View>
  );
}

function FeatureIcon({
  kind,
  color,
}: {
  kind: "chat" | "computer" | "apps" | "voice";
  color: string;
}) {
  if (kind === "chat") {
    return (
      <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
        <Path
          d="M21 12a8 8 0 0 1-8 8H7l-4 2 1.2-3.6A8 8 0 1 1 21 12Z"
          stroke={color}
          strokeWidth={1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    );
  }
  if (kind === "computer") {
    return (
      <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
        <Path
          d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6Z M8 20h8 M12 17v3"
          stroke={color}
          strokeWidth={1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    );
  }
  if (kind === "apps") {
    return (
      <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
        <Path
          d="M4 4h6v6H4V4Z M14 4h6v6h-6V4Z M4 14h6v6H4v-6Z M14 14h6v6h-6v-6Z"
          stroke={color}
          strokeWidth={1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    );
  }
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z M19 11a7 7 0 0 1-14 0 M12 18v3 M9 21h6"
        stroke={color}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
