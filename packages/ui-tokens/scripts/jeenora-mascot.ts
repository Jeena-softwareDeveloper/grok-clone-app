/** The Jeenora Desk mascot as SVG, drawn like `JeenoraEmblem` in @rakazo/ui-web. */
type MascotColors = {
  aura: string;
  bodyLight: string;
  bodyMid: string;
  bodyCore: string;
  bodyDeep: string;
  limbLight: string;
  limbMid: string;
  limbDeep: string;
  antenna: string;
  ink: string;
  blush: string;
};

export const CORAL: MascotColors = {
  aura: "#FF7A5F",
  bodyLight: "#FFC7B2",
  bodyMid: "#FF967C",
  bodyCore: "#FF6B53",
  bodyDeep: "#E64A38",
  limbLight: "#FFAC94",
  limbMid: "#FF745B",
  limbDeep: "#DE4634",
  antenna: "#FF8D74",
  ink: "#23100C",
  blush: "#E6392E",
};

/** A cream mascot that reads on a coral plate. */
export const CREAM: MascotColors = {
  aura: "#FFFFFF",
  bodyLight: "#FFFFFF",
  bodyMid: "#FFF4EF",
  bodyCore: "#FFE6DC",
  bodyDeep: "#FFD2C3",
  limbLight: "#FFFFFF",
  limbMid: "#FFEDE6",
  limbDeep: "#FFD9CC",
  antenna: "#FFF0EA",
  ink: "#23100C",
  blush: "#FF8D74",
};

/** A square SVG of the mascot on `background` (a colour, or a two-stop radial gradient). */
export function mascotSvg(
  size: number,
  colors: MascotColors = CORAL,
  background?: string | readonly [string, string],
): string {
  const plate =
    background === undefined
      ? ""
      : typeof background === "string"
        ? `<rect width="100" height="100" fill="${background}"/>`
        : `<rect width="100" height="100" fill="url(#bg)"/>`;
  const plateGradient = Array.isArray(background)
    ? `<radialGradient id="bg" cx="50%" cy="50%" r="60%"><stop offset="0%" stop-color="${background[0]}"/><stop offset="100%" stop-color="${background[1]}"/></radialGradient>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100" fill="none">
  <defs>
    ${plateGradient}
    <radialGradient id="aura" cx="50%" cy="52%" r="48%"><stop offset="45%" stop-color="${colors.aura}" stop-opacity="0.48"/><stop offset="100%" stop-color="${colors.aura}" stop-opacity="0"/></radialGradient>
    <radialGradient id="body" cx="40%" cy="30%" r="72%" fx="36%" fy="26%"><stop offset="0%" stop-color="${colors.bodyLight}"/><stop offset="35%" stop-color="${colors.bodyMid}"/><stop offset="76%" stop-color="${colors.bodyCore}"/><stop offset="100%" stop-color="${colors.bodyDeep}"/></radialGradient>
    <radialGradient id="limb" cx="36%" cy="30%" r="72%"><stop offset="0%" stop-color="${colors.limbLight}"/><stop offset="65%" stop-color="${colors.limbMid}"/><stop offset="100%" stop-color="${colors.limbDeep}"/></radialGradient>
  </defs>
  ${plate}
  <circle cx="50" cy="52" r="44" fill="url(#aura)"/>
  <path d="M39 27C37 19 33 16 28 16.5" stroke="${colors.antenna}" stroke-width="5.4" stroke-linecap="round"/>
  <path d="M61 27C63 19 67 16 72 16.5" stroke="${colors.antenna}" stroke-width="5.4" stroke-linecap="round"/>
  <ellipse cx="40.5" cy="79.5" rx="6.2" ry="7" fill="url(#limb)"/>
  <ellipse cx="59.5" cy="79.5" rx="6.2" ry="7" fill="url(#limb)"/>
  <ellipse cx="50" cy="52" rx="30.5" ry="28.5" fill="url(#body)"/>
  <circle cx="20.5" cy="54.5" r="7.2" fill="url(#limb)"/>
  <circle cx="79.5" cy="54.5" r="7.2" fill="url(#limb)"/>
  <path d="M31.5 34.5C35.5 30 41.5 27.5 47.5 27.5" stroke="#FFFFFF" stroke-opacity="0.72" stroke-width="4.2" stroke-linecap="round"/>
  <circle cx="28.2" cy="39.2" r="1.9" fill="#FFFFFF" fill-opacity="0.68"/>
  <circle cx="40.2" cy="51.2" r="4.3" fill="${colors.ink}"/>
  <circle cx="38.8" cy="49.7" r="1.5" fill="#FFFFFF"/>
  <circle cx="59.8" cy="51.2" r="4.3" fill="${colors.ink}"/>
  <circle cx="58.4" cy="49.7" r="1.5" fill="#FFFFFF"/>
  <path d="M46.6 53.6C48 56.2 52 56.2 53.4 53.6" stroke="${colors.ink}" stroke-width="2.4" stroke-linecap="round"/>
  <path d="M31.5 58.2L33.6 55.8M34.8 59L36.9 56.6" stroke="${colors.blush}" stroke-opacity="0.72" stroke-width="1.9" stroke-linecap="round"/>
  <path d="M63.1 59L65.2 56.6M66.4 58.2L68.5 55.8" stroke="${colors.blush}" stroke-opacity="0.72" stroke-width="1.9" stroke-linecap="round"/>
</svg>`;
}

/** The app icon variants beyond the default, by id; ids match `APP_ICONS` in the contracts. */
export const APP_ICON_VARIANTS = {
  light: () => mascotSvg(1024, CORAL, ["#FFFFFF", "#FBE6DF"]),
  midnight: () => mascotSvg(1024, CORAL, ["#1D2440", "#0A0E1C"]),
  coral: () => mascotSvg(1024, CREAM, ["#FF8466", "#E04A35"]),
} as const;
