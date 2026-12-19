import { useId } from "react";
import Svg, {
  Circle,
  Defs,
  Ellipse,
  LinearGradient,
  Path,
  RadialGradient,
  Stop,
} from "react-native-svg";
import { JEENORA_MASCOT_PALETTE as MASCOT } from "../auth/mascot-palette";

/**
 * Transparent coral Jeenora Desk mascot artwork for mobile (matching JeenoraEmblem in @rakazo/ui-web),
 * without any dark square tile behind it.
 */
export function JeenoraEmblem({
  size = 44,
  showEyes = true,
}: {
  size?: number;
  showEyes?: boolean;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" fill="none">
      <Defs>
        <RadialGradient id={`hub-aura-${uid}`} cx="50%" cy="52%" r="50%">
          <Stop offset="48%" stopColor={MASCOT.aura} stopOpacity="0.38" />
          <Stop offset="100%" stopColor={MASCOT.aura} stopOpacity="0" />
        </RadialGradient>
        <RadialGradient id={`hub-body-${uid}`} cx="40%" cy="30%" r="72%" fx="36%" fy="26%">
          <Stop offset="0%" stopColor={MASCOT.bodyLight} />
          <Stop offset="35%" stopColor={MASCOT.bodyMid} />
          <Stop offset="76%" stopColor={MASCOT.bodyCore} />
          <Stop offset="100%" stopColor={MASCOT.bodyDeep} />
        </RadialGradient>
        <RadialGradient id={`hub-limb-${uid}`} cx="36%" cy="30%" r="72%">
          <Stop offset="0%" stopColor={MASCOT.limbLight} />
          <Stop offset="65%" stopColor={MASCOT.limbMid} />
          <Stop offset="100%" stopColor={MASCOT.limbDeep} />
        </RadialGradient>
        <LinearGradient id={`hub-ant-${uid}`} x1="50%" y1="0%" x2="50%" y2="100%">
          <Stop offset="0%" stopColor={MASCOT.antennaTop} />
          <Stop offset="100%" stopColor={MASCOT.bodyCore} />
        </LinearGradient>
      </Defs>
      <Circle cx={50} cy={52} r={46} fill={`url(#hub-aura-${uid})`} />
      <Path
        d="M39 27C37 19 33 16 28 16.5"
        stroke={`url(#hub-ant-${uid})`}
        strokeWidth={5.4}
        strokeLinecap="round"
      />
      <Path
        d="M61 27C63 19 67 16 72 16.5"
        stroke={`url(#hub-ant-${uid})`}
        strokeWidth={5.4}
        strokeLinecap="round"
      />
      <Ellipse cx={40.5} cy={79.5} rx={6.2} ry={7} fill={`url(#hub-limb-${uid})`} />
      <Ellipse cx={59.5} cy={79.5} rx={6.2} ry={7} fill={`url(#hub-limb-${uid})`} />
      <Ellipse cx={50} cy={52} rx={30.5} ry={28.5} fill={`url(#hub-body-${uid})`} />
      <Path
        d="M31.5 34.5C35.5 30 41.5 27.5 47.5 27.5"
        stroke={MASCOT.shine}
        strokeOpacity={0.72}
        strokeWidth={4.2}
        strokeLinecap="round"
      />
      <Circle cx={28.2} cy={39.2} r={1.9} fill={MASCOT.shine} fillOpacity={0.68} />
      {showEyes ? (
        <>
          <Circle cx={40.2} cy={51.2} r={4.3} fill={MASCOT.ink} />
          <Circle cx={38.8} cy={49.7} r={1.5} fill={MASCOT.shine} />
          <Circle cx={59.8} cy={51.2} r={4.3} fill={MASCOT.ink} />
          <Circle cx={58.4} cy={49.7} r={1.5} fill={MASCOT.shine} />
        </>
      ) : null}
      <Path
        d="M46.6 54.4C48 57 52 57 53.4 54.4"
        stroke={MASCOT.ink}
        strokeWidth={2.4}
        strokeLinecap="round"
      />
      <Path
        d="M31.5 58.2L33.6 55.8M34.8 59L36.9 56.6"
        stroke={MASCOT.blush}
        strokeOpacity={0.72}
        strokeWidth={1.9}
        strokeLinecap="round"
      />
      <Path
        d="M63.1 59L65.2 56.6M66.4 58.2L68.5 55.8"
        stroke={MASCOT.blush}
        strokeOpacity={0.72}
        strokeWidth={1.9}
        strokeLinecap="round"
      />
      <Circle cx={20.5} cy={54.5} r={7.2} fill={`url(#hub-limb-${uid})`} />
      <Circle cx={79.5} cy={54.5} r={7.2} fill={`url(#hub-limb-${uid})`} />
    </Svg>
  );
}
