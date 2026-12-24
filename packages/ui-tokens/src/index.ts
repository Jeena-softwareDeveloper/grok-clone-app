export const APPEARANCE_PREFERENCES = ["system", "light", "dark"] as const;

export type AppearancePreference = (typeof APPEARANCE_PREFERENCES)[number];

export type ResolvedAppearance = "light" | "dark";

export const UI_APPEARANCE_STORAGE_KEY = "rakazo.uiAppearance";

/**
 * Semantic palette shared by web, Electron, and Expo. Names follow the shadcn
 * convention so the same slot means the same thing on every surface: a `border`
 * is always a border and never a fill.
 */
export type ColorTokens = {
  background: string;
  /** Modals: a step lighter than the page so they read as raised above it. */
  dialog: string;
  foreground: string;
  card: string;
  cardForeground: string;
  popover: string;
  popoverForeground: string;
  /** Fill and hairline where native Liquid Glass is unavailable (Android, iOS before 26). */
  glassFill: string;
  glassStroke: string;
  primary: string;
  primaryForeground: string;
  secondary: string;
  secondaryForeground: string;
  chatUser: string;
  /** White in both themes: the user bubble is a solid fill (light grey in dark, near-black in light). */
  chatUserForeground: string;
  muted: string;
  mutedForeground: string;
  /** Tertiary text: placeholders, list markers, quote bars, timestamps. */
  faintForeground: string;
  accent: string;
  accentForeground: string;
  /** Destructive text and outlines. */
  destructive: string;
  /** Solid destructive fill (Hang up, a filled Delete); its text is `destructiveForeground`. */
  destructiveFill: string;
  destructiveForeground: string;
  border: string;
  input: string;
  ring: string;
  sidebar: string;
  sidebarForeground: string;
  sidebarBorder: string;
  sidebarAccent: string;
  sidebarAccentForeground: string;
  link: string;
  /** Backing behind a link's site icon. White in both themes so dark logos stay visible on any bubble. */
  faviconPlate: string;
  success: string;
  warning: string;
  statusWorking: string;
  /** Unread dot. The one blue in the inbox, in both themes. */
  unread: string;
  /** Working dot on a busy bot's avatar. The one green, in both themes. */
  workingDot: string;
  overlay: string;
  scrollbar: string;
  scrollbarHover: string;
  /** The folded page icon a chat names a page with: its sheet, edge, fold and two text lines. */
  pageIconSheet: string;
  pageIconEdge: string;
  pageIconFold: string;
  pageIconLine: string;
  pageIconLineSoft: string;
  /** The rounded page tile on a page card's footer: fill, edge and its text lines. */
  pageTile: string;
  pageTileEdge: string;
  pageTileLine: string;
};

export const darkTokens = {
  background: "#0B1120",
  dialog: "#151F33",
  foreground: "#F8FAFC",
  card: "#172338",
  cardForeground: "#F8FAFC",
  popover: "#172338",
  popoverForeground: "#F8FAFC",
  glassFill: "#1E2D45",
  glassStroke: "#93C5FD2E",
  primary: "#FF7A5F",
  primaryForeground: "#23100C",
  secondary: "#FF7A5F29",
  secondaryForeground: "#F8FAFC",
  chatUser: "#B5361F",
  chatUserForeground: "#FFFFFF",
  muted: "#1A273D",
  mutedForeground: "#CBD5E1B8",
  faintForeground: "#CBD5E18F",
  accent: "#FF7A5F33",
  accentForeground: "#F8FAFC",
  destructive: "#FF9592",
  destructiveFill: "#E5484D",
  destructiveForeground: "#FFFFFF",
  border: "#93C5FD1F",
  input: "#64748B99",
  ring: "#FF7A5F",
  sidebar: "#111A2C",
  sidebarForeground: "#F8FAFC",
  sidebarBorder: "#93C5FD1F",
  sidebarAccent: "#3A221D",
  sidebarAccentForeground: "#F8FAFC",
  link: "#60A5FA",
  faviconPlate: "#FFFFFF",
  success: "#3FA266",
  warning: "#DB941E",
  statusWorking: "#60A5FA",
  unread: "#006CEB",
  workingDot: "#3FA266",
  overlay: "rgba(6, 11, 24, 0.42)",
  scrollbar: "#1E293B",
  scrollbarHover: "#334155",
  pageIconSheet: "#1E293B",
  pageIconEdge: "#2A384D",
  pageIconFold: "#334155",
  pageIconLine: "#7C8EA6",
  pageIconLineSoft: "#475569",
  pageTile: "#1E293B",
  pageTileEdge: "#334155",
  pageTileLine: "#64748B",
} as const satisfies ColorTokens;

export const lightTokens = {
  background: "#F9FBFE",
  dialog: "#FFFFFF",
  foreground: "#0F172A",
  card: "#E7EFF8",
  cardForeground: "#0F172A",
  popover: "#FFFFFF",
  popoverForeground: "#0F172A",
  glassFill: "#FFFFFF",
  glassStroke: "#1E3A8A1F",
  primary: "#C23A26",
  primaryForeground: "#FFFFFF",
  secondary: "#E64A381A",
  secondaryForeground: "#0F172A",
  chatUser: "#A8321F",
  chatUserForeground: "#FFFFFF",
  muted: "#EEF3F9",
  mutedForeground: "#1E293BD1",
  faintForeground: "#475569B8",
  accent: "#E64A381F",
  accentForeground: "#0F172A",
  destructive: "#C42228",
  destructiveFill: "#E5484D",
  destructiveForeground: "#FFFFFF",
  border: "#1E3A8A1A",
  input: "#33415552",
  ring: "#D9442F",
  sidebar: "#EFF4FA",
  sidebarForeground: "#0F172A",
  sidebarBorder: "#1E3A8A1A",
  sidebarAccent: "#FFFFFF",
  sidebarAccentForeground: "#0F172A",
  link: "#0C64C1",
  faviconPlate: "#FFFFFF",
  success: "#007041",
  warning: "#885A07",
  statusWorking: "#0C64C1",
  unread: "#006CEB",
  workingDot: "#3FA266",
  overlay: "rgba(15, 23, 42, 0.24)",
  scrollbar: "#CBD5E1",
  scrollbarHover: "#94A3B8",
  pageIconSheet: "#E2E8F0",
  pageIconEdge: "#CBD5E1",
  pageIconFold: "#CBD5E1",
  pageIconLine: "#64748B",
  pageIconLineSoft: "#94A3B8",
  pageTile: "#E6ECF4",
  pageTileEdge: "#CBD5E1",
  pageTileLine: "#94A3B8",
} as const satisfies ColorTokens;

/** Web and Electron only: the primary fill's hover and disabled states. Mobile has no hover. */
export type WebColorTokens = ColorTokens & {
  primaryHover: string;
  primaryDisabled: string;
};

/**
 * Web and Electron values for the tokens they draw differently from the palettes above, which
 * follow the iOS system design for mobile. Mobile reads `darkTokens` / `lightTokens`; web reads
 * `tokens.css`, rendered from these merged palettes. Surfaces are opaque; text, borders, hover
 * and selection are the ink at an opacity, so they read the same on every surface.
 */
export const webDarkOverrides = {
  background: "#0B1120",
  dialog: "#131C31",
  foreground: "#F8FAFC",
  card: "#172338",
  cardForeground: "#F8FAFC",
  popover: "#172338",
  popoverForeground: "#F8FAFC",
  primary: "#FF7A5F",
  primaryHover: "#FF967C",
  primaryDisabled: "#FF7A5F3D",
  primaryForeground: "#23100C",
  secondary: "#FF7A5F1F",
  secondaryForeground: "#F8FAFC",
  chatUser: "#B5361F",
  chatUserForeground: "#FFFFFF",
  muted: "#1A273D",
  mutedForeground: "#E2E8F0",
  faintForeground: "#CBD5E1",
  accent: "#FF7A5F29",
  accentForeground: "#F8FAFC",
  destructive: "#FF6463",
  destructiveFill: "#CF2B35",
  border: "#93C5FD21",
  input: "#93C5FD3D",
  ring: "#FF7A5F",
  sidebar: "#0F172A",
  sidebarForeground: "#F8FAFC",
  sidebarBorder: "#93C5FD1A",
  sidebarAccent: "#FF7A5F24",
  sidebarAccentForeground: "#F8FAFC",
  link: "#60A5FA",
  success: "#10B981",
  warning: "#F59E0B",
  statusWorking: "#60A5FA",
  unread: "#3B82F6",
  workingDot: "#10B981",
  overlay: "#020617B8",
  scrollbar: "#94A3B838",
  scrollbarHover: "#94A3B880",
} as const satisfies Partial<WebColorTokens>;

export const webLightOverrides = {
  background: "#F8FAFC",
  foreground: "#0F172A",
  card: "#FFFFFF",
  cardForeground: "#0F172A",
  popoverForeground: "#0F172A",
  primary: "#C23A26",
  primaryHover: "#A8321F",
  primaryDisabled: "#C23A2633",
  primaryForeground: "#FFFFFF",
  secondary: "#E64A3812",
  secondaryForeground: "#0F172A",
  muted: "#EEF2F7",
  mutedForeground: "#334155",
  faintForeground: "#64748B",
  accent: "#E64A3814",
  accentForeground: "#0F172A",
  destructive: "#CD2834",
  destructiveFill: "#E72E3B",
  border: "#DDE5F0",
  input: "#CBD5E1",
  ring: "#D9442F",
  sidebar: "#EFF4FA",
  sidebarForeground: "#0F172A",
  sidebarBorder: "#DDE5F0",
  sidebarAccent: "#FBE1DA",
  sidebarAccentForeground: "#0F172A",
  chatUser: "#C23A26",
  chatUserForeground: "#FFFFFF",
  link: "#0B6DD3",
  success: "#00854A",
  warning: "#9A5500",
  statusWorking: "#0B6DD3",
  unread: "#0B6DD3",
  workingDot: "#10AB61",
  overlay: "#0F172A66",
  scrollbar: "#94A3B84D",
  scrollbarHover: "#64748B99",
} as const satisfies Partial<WebColorTokens>;

export const webDarkTokens: WebColorTokens = { ...darkTokens, ...webDarkOverrides };
export const webLightTokens: WebColorTokens = { ...lightTokens, ...webLightOverrides };

/** Dark palette. Prefer `tokensForAppearance` when theme-aware. */
export const tokens = darkTokens;

export const RADIUS = "0.75rem";

/** Mobile corner radii shared across inputs, grouped lists, thread cards, and pills. */
export const mobileRadius = { input: 12, group: 16, card: 18, pill: 999 } as const;

export const fontWeight = { regular: "400", medium: "500", semibold: "600" } as const;

/**
 * Native text styles on the system font, in points: iOS body text is 17/22. Titles use the
 * font's own line spacing, written out so they don't inherit a smaller body line height.
 */
export const typeScale = {
  title: { fontSize: 22, lineHeight: 26, fontWeight: fontWeight.semibold },
  headline: { fontSize: 19, lineHeight: 23, fontWeight: fontWeight.semibold },
  cardTitle: { fontSize: 17, lineHeight: 22, fontWeight: fontWeight.medium },
  body: { fontSize: 17, lineHeight: 22 },
  secondary: { fontSize: 15, lineHeight: 19 },
  caption: { fontSize: 14, lineHeight: 18 },
  footnote: { fontSize: 12, lineHeight: 16 },
} as const;

/**
 * Text grows with the iOS text size until body text reaches 23pt, the xxxLarge size. Larger
 * accessibility sizes keep that size, so message bubbles, rows and cards keep their layout.
 */
export const MAX_FONT_SCALE = 23 / typeScale.body.fontSize;

/**
 * The rising bars on the page icon, the same in both themes. The folded icon was measured from
 * the chat chip; the card footer's tile draws them a little brighter.
 */
export const pageIconBars = ["#489D61", "#E7712E", "#BC3B3D", "#3E82F3"] as const;
export const pageTileBars = ["#5AC078", "#E9993A", "#E87031", "#3E82F4"] as const;

/**
 * Bot-built pages: data series and status tones, a step deeper on white. Kept out of tokens.css
 * because only the sandboxed page document uses them, never the app's own chrome.
 */
export const pageKitPalette = {
  dark: {
    c1: "#1084FE",
    c2: "#FF9800",
    c3: "#00BCA6",
    c4: "#69D290",
    c5: "#E76265",
    rest: "#084382",
    area: ".24",
    other: "#777777",
    negative: "#FF263C",
    seq1: "#084382",
    seq2: "#0C64C1",
    seq3: "#1084FE",
    seq4: "#459FFE",
    seq5: "#80BEFE",
    success: "#38D591",
    warning: "#FFAF38",
    danger: "#FF5667",
    accent: "#459FFE",
    accentDeep: "#80befe",
    successDeep: "#78e2b4",
    warningDeep: "#ffc878",
    dangerDeep: "#ff8c98",
    div1: "#FF5667",
    div2: "#82131F",
    div3: "#262626",
    div4: "#084382",
    div5: "#459FFE",
    fillStrong: "rgba(119,119,119,.17)",
    cardSurface: "#181818",
    cardShadowNear: "#0006",
    cardShadowFar: "#0000004d",
    controlFill: "#7777772c",
    controlHoverFill: "#77777747",
    buttonFill: "#fafafa",
    buttonHoverFill: "#d5d5d5",
    buttonInk: "#141414",
    optionFill: "#181818",
    checkedFill: "#5a5a5a",
  },
  light: {
    c1: "#1084FE",
    c2: "#FF9800",
    c3: "#00BCA6",
    c4: "#009957",
    c5: "#C21D2E",
    rest: "#80BEFE",
    area: ".16",
    other: "#777777",
    negative: "#FF263C",
    seq1: "#80BEFE",
    seq2: "#459FFE",
    seq3: "#1084FE",
    seq4: "#0C64C1",
    seq5: "#084382",
    // Tone inks are text too, so on white and on their own tint they hold 4.5:1.
    success: "#006B3C",
    warning: "#8A5100",
    danger: "#B01A2A",
    accent: "#0A58AB",
    accentDeep: "#084382",
    successDeep: "#00673a",
    warningDeep: "#824e00",
    dangerDeep: "#82131f",
    div1: "#C21D2E",
    div2: "#FF8C98",
    div3: "#E8E8E8",
    div4: "#80BEFE",
    div5: "#0C64C1",
    fillStrong: "rgba(119,119,119,.11)",
    cardSurface: "#fcfcfc",
    cardShadowNear: "#0000000f",
    cardShadowFar: "#00000012",
    controlFill: "#77777717",
    controlHoverFill: "#77777726",
    buttonFill: "#070707",
    buttonHoverFill: "#2f2f2f",
    buttonInk: "#fcfcfc",
    optionFill: "#fcfcfc",
    checkedFill: "#a5a5a5",
  },
  // The same in both themes: ink on colour, the print paper and shadows.
  shared: {
    onColor: "#fcfcfc",
    onTone: "#121212",
    onDeepTone: "#fff",
    paper: "#fff",
    mask: "#000",
    tipShadow: "rgba(0,0,0,.18)",
    dotShadow: "#00000059",
  },
} as const;

/** The ink of a drawn bot's eyes, the same on every body colour and in both themes. */
export const botEyeColor = "#101014";

export const botColors = [
  "#3EC5A8",
  "#F5A03C",
  "#6A6BF5",
  "#9B5CF6",
  "#3B82F6",
  "#F2622A",
  "#D9508A",
] as const;

/**
 * The gradient behind an installed page app's icon, top to bottom, by the color the bot chose.
 * Keys match `PAGE_ICON_COLORS` in the contracts.
 */
export const pageAppIconGradients = {
  blue: ["#60A5FA", "#2563EB"],
  indigo: ["#818CF8", "#4F46E5"],
  purple: ["#C084FC", "#7C3AED"],
  pink: ["#F472B6", "#DB2777"],
  red: ["#F87171", "#DC2626"],
  orange: ["#FB923C", "#EA580C"],
  yellow: ["#FCD34D", "#D97706"],
  green: ["#34D399", "#059669"],
  teal: ["#2DD4BF", "#0D9488"],
  gray: ["#9CA3AF", "#4B5563"],
} as const satisfies Record<string, readonly [string, string]>;

/** The page glyph on every app icon plate. */
export const pageAppIconGlyph = "#FFFFFF";

export function isAppearancePreference(
  value: string | null | undefined,
): value is AppearancePreference {
  return value === "system" || value === "light" || value === "dark";
}

export function normalizeAppearancePreference(
  raw: string | null | undefined,
): AppearancePreference {
  return isAppearancePreference(raw) ? raw : "system";
}

export type ResolveAppearancePreferenceOptions = {
  stored?: string | null;
  storage?: Pick<Storage, "getItem"> | null;
};

function getLocalStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function resolveAppearancePreference(
  options: ResolveAppearancePreferenceOptions = {},
): AppearancePreference {
  const stored =
    options.stored !== undefined
      ? options.stored
      : readStoredAppearance(options.storage ?? getLocalStorage());
  return normalizeAppearancePreference(stored);
}

export function persistAppearancePreference(
  preference: AppearancePreference,
  storage: Pick<Storage, "setItem"> | null = getLocalStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(UI_APPEARANCE_STORAGE_KEY, preference);
  } catch {
    // Ignore quota / private-mode failures; in-memory preference still applies.
  }
}

export function resolveAppearance(
  preference: AppearancePreference,
  system: ResolvedAppearance = "dark",
): ResolvedAppearance {
  if (preference === "system") return system;
  return preference;
}

export function tokensForAppearance(appearance: ResolvedAppearance): ColorTokens {
  return appearance === "light" ? lightTokens : darkTokens;
}

/** The web and Electron palette; `tokensForAppearance` is the mobile one. */
export function webTokensForAppearance(appearance: ResolvedAppearance): WebColorTokens {
  return appearance === "light" ? webLightTokens : webDarkTokens;
}

function readStoredAppearance(storage: Pick<Storage, "getItem"> | null | undefined): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(UI_APPEARANCE_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** `cardForeground` -> `--card-foreground` */
export function cssVariableName(token: keyof WebColorTokens): string {
  return `--${token.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}

function renderBlock(selector: string, colorScheme: ResolvedAppearance, palette: WebColorTokens) {
  const lines = (Object.keys(palette) as (keyof WebColorTokens)[]).map(
    (token) => `  ${cssVariableName(token)}: ${palette[token].toLowerCase()};`,
  );
  return `${selector} {\n  color-scheme: ${colorScheme};\n${lines.join("\n")}\n  --radius: ${RADIUS};\n}`;
}

/** The CSS in `tokens.css` (web and Electron). Generated from the web palettes so both stay in sync. */
export function renderTokensCss(): string {
  return `${[
    "/* Generated by `pnpm --filter @rakazo/ui-tokens generate`. Edit src/index.ts instead. */",
    renderBlock(':root,\n[data-theme="dark"]', "dark", webDarkTokens),
    renderBlock('[data-theme="light"]', "light", webLightTokens),
  ].join("\n\n")}\n`;
}
