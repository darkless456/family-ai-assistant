/**
 * @family-ai/design-tokens — design spec single source of truth.
 * Layers: primitive (raw values, internal) -> semantic (the only layer
 * business code may use) -> component (defined inside shared-ui).
 * See docs/2026-12-24-monorepo-conventions.md §3.
 *
 * Values are adapted from NovaPersonalAgent (NearSide, https://github.com/deepnovacore/NovaPersonalAgent):
 * mobile palette/type/radius levels from clients/flutter/lib/ui/theme.dart and
 * the six accent families from clients/desktop/src/renderer/accent-tint.mjs;
 * 4px spacing, control heights, focus ring and motion durations/easings from
 * clients/desktop/src/renderer/design-tokens.css and react/theme.css.
 * This file contains token data only, no upstream code. Desktop-only compact
 * type (13px base) and the three-step hover/press accent are not carried
 * over; mobile rules (NovaText scale, 44pt minimum touch target) win.
 * Existing field names (`color.background`, `spacing.lg`, `fontSize.lg`,
 * `radius.sm`…) are kept and remapped to the values above.
 */

export type ColorScheme = 'light' | 'dark';
export type AccentTintId = 'nova' | 'sprig' | 'mallow' | 'pip' | 'rose' | 'slate';
export type FontWeight = '400' | '500' | '600' | '700';

const primitive = {
  color: {
    // Slate neutrals (Nova page/cell/inset/line/ink, light then dark).
    page: '#ffffff',
    pageDark: '#0f1216',
    canvas: '#f7f8fa',
    canvasDark: '#0f1216',
    cell: '#f3f5f8',
    cellDark: '#171b21',
    cellPressed: '#e7ebf0',
    inset: '#eef1f5',
    insetDark: '#1e232b',
    line: '#dde2ea',
    lineDark: '#2a313b',
    lineStrong: '#c9d0da',
    lineStrongDark: '#3a4350',
    ink: '#1b2027',
    inkDark: '#e6e9ee',
    inkDim: '#4f5863',
    inkDimDark: '#a7b0bc',
    inkFaint: '#656e79',
    inkFaintDark: '#8691a0',
    // Fixed semantic hues; these never follow the accent tint.
    onAccent: '#ffffff',
    onAccentDark: '#0b1220',
    voice: '#5a5fd6',
    voiceDark: '#818cf8',
    voiceWash: '#ecedfd',
    voiceWashDark: '#23244a',
    star: '#f29a1f',
    starDark: '#f2a93b',
    starInk: '#884d07',
    starInkDark: '#f2b54f',
    starWash: '#fff1dc',
    starWashDark: '#2e2414',
    amber: '#884d07',
    amberDark: '#f2a93b',
    ok: '#1e7a3a',
    okDark: '#4cc27a',
    okWash: '#e6f4ea',
    okWashDark: '#13281b',
    mint: '#3dbe8b',
    danger: '#b42318',
    dangerDark: '#ff7b72',
    dangerWash: '#fdecea',
    dangerWashDark: '#34181a',
    onDanger: '#ffffff',
    onDangerDark: '#1a0b0b',
    groundCool: '#e8f0f9',
    groundCoolDark: '#162331',
    groundWarm: '#f7efe5',
    groundWarmDark: '#231d25',
    hueAppearance: '#a85f08',
    hueOutside: '#0f766e',
    hueOutsideDark: '#2dd4bf',
    black: '#000000',
    transparent: 'transparent',
  },
} as const;

/** Six accent families (NovaTint). Light/dark: accent, pressed, wash, ink. */
export interface AccentTintValues {
  accent: string;
  pressed: string;
  wash: string;
  ink: string;
}

export interface AccentTint {
  name: { 'zh-CN': string; en: string };
  light: AccentTintValues;
  dark: AccentTintValues;
}

export const accentTints: Record<AccentTintId, AccentTint> = {
  nova: {
    name: { 'zh-CN': 'NearSide 蓝', en: 'NearSide blue' },
    light: { accent: '#2f62de', pressed: '#2251c6', wash: '#e4edfe', ink: '#1f4fc4' },
    dark: { accent: '#6b9cff', pressed: '#8fb3ff', wash: 'rgba(107,156,255,.16)', ink: '#a9c4ff' },
  },
  sprig: {
    name: { 'zh-CN': '芽芽绿', en: 'Sprig green' },
    light: { accent: '#4f7a55', pressed: '#42684a', wash: '#e9f0ea', ink: '#3d6043' },
    dark: { accent: '#8fbf96', pressed: '#aed3b3', wash: 'rgba(143,191,150,.16)', ink: '#b8dcbd' },
  },
  mallow: {
    name: { 'zh-CN': '棉棉紫', en: 'Mallow violet' },
    light: { accent: '#6e679e', pressed: '#5d578a', wash: '#ecebf4', ink: '#575080' },
    dark: { accent: '#a9a3d9', pressed: '#c2bde6', wash: 'rgba(169,163,217,.16)', ink: '#cbc7ee' },
  },
  pip: {
    name: { 'zh-CN': '啾啾赭', en: 'Pip ochre' },
    light: { accent: '#96612f', pressed: '#82532a', wash: '#f4ede6', ink: '#7a4f27' },
    dark: { accent: '#d6a370', pressed: '#e3bc93', wash: 'rgba(214,163,112,.16)', ink: '#ecc9a3' },
  },
  rose: {
    name: { 'zh-CN': '豆沙粉', en: 'Dusty rose' },
    light: { accent: '#a35a73', pressed: '#8c4c62', wash: '#f4eaee', ink: '#834659' },
    dark: { accent: '#dc97ae', pressed: '#e8b4c6', wash: 'rgba(220,151,174,.16)', ink: '#f0c3d2' },
  },
  slate: {
    name: { 'zh-CN': '墨灰', en: 'Slate' },
    light: { accent: '#4d5560', pressed: '#3f4650', wash: '#eceef1', ink: '#3b424b' },
    dark: { accent: '#aab3be', pressed: '#c3cad3', wash: 'rgba(170,179,190,.16)', ink: '#ccd3dc' },
  },
};

export interface SemanticColorTokens {
  /** Page background. Alias of `page`, kept for existing callers. */
  background: string;
  /** Flat content-page ground under raised cards; gradient grounds excepted. */
  canvas: string;
  page: string;
  surface: {
    /** Raised card on the page (Nova resting surface). */
    primary: string;
    /** Grouped-list cell (Nova `cell`). */
    secondary: string;
    /** Recessed well: icon tiles, input fills, avatar fallbacks. */
    inset: string;
    /** Bottom sheet / pushed secondary page ground. */
    sheet: string;
    /** Rows on `sheet`. */
    sheetCell: string;
    /** Pressed cell. */
    pressed: string;
  };
  text: { primary: string; secondary: string; tertiary: string };
  border: { subtle: string; strong: string };
  accent: { primary: string; pressed: string; onAccent: string; wash: string; ink: string };
  voice: { primary: string; onVoice: string; wash: string };
  star: { primary: string; ink: string; wash: string };
  /** Amber as readable text (warnings, due dates). */
  amber: { primary: string };
  ok: { primary: string; wash: string; mint: string };
  danger: { primary: string; wash: string; onDanger: string };
  /** Gradient ground ends (home/chat); middle stop is `page`. See `gradient`. */
  ground: { cool: string; warm: string };
  /** Fixed group hues for icon wells; never follow the accent tint. */
  hue: {
    models: string;
    conversation: string;
    appearance: string;
    devices: string;
    outside: string;
    data: string;
  };
}

/** 4px spacing scale (desktop --space-1..8) plus legacy named aliases. */
export const spacing = {
  1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 7: 32, 8: 40,
  xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 40,
} as const;
export type SpacingTokens = typeof spacing;

/**
 * Radius by layer (NovaRadius): control 8, panel 12, bubble 18, sheet 24.
 * `xs/sm/md/lg` keep the previous scale (4/8/12/16); `pill` is for chips
 * and circular indicators only.
 */
export const radius = {
  xs: 4, sm: 8, md: 12, lg: 16, pill: 999,
  control: 8, panel: 12, bubble: 18, sheet: 24, tail: 6,
} as const;
export type RadiusTokens = typeof radius;

/** Legacy size shortcuts remapped to NovaText: caption/body/title. */
export const fontSize = { sm: 13, md: 16, lg: 22 } as const;
export type FontSizeTokens = typeof fontSize;

/** System stacks only (no bundled fonts). RN uses the platform default face. */
export const fontFamily = {
  sans: ['-apple-system', 'BlinkMacSystemFont', 'SF Pro Text', 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', 'sans-serif'],
  mono: ['ui-monospace', 'SF Mono', 'Menlo', 'Consolas', 'PingFang SC', 'monospace'],
} as const;

export interface TextStyleToken {
  fontSize: number;
  /** Absolute line height (NovaText height multiplier × fontSize, rounded). */
  lineHeight: number;
  fontWeight: FontWeight;
  color: string;
}

export interface TypographyTokens {
  title: TextStyleToken;
  heading: TextStyleToken;
  body: TextStyleToken;
  caption: TextStyleToken;
  group: TextStyleToken;
}

/** RN shadow approximation of Nova surface levels (single shadow per level). */
export interface ShadowToken {
  shadowColor: string;
  shadowOffset: { width: number; height: number };
  shadowOpacity: number;
  shadowRadius: number;
  elevation: number;
}

export interface ElevationTokens {
  settled: ShadowToken;
  resting: ShadowToken;
  lifted: ShadowToken;
  floating: ShadowToken;
  floatingRaised: ShadowToken;
}

export const control = {
  height: { sm: 28, md: 32, lg: 36 },
  /** Minimum touch target (Nova chip target), above the desktop heights. */
  minTouchTarget: 44,
} as const;
export type ControlTokens = typeof control;

export const focusRing = { width: 2, offset: 2 } as const;

export const motion = {
  duration: {
    press: 100,
    menu: 120,
    quick: 160,
    base: 240,
    tab: 260,
    sheet: 300,
    page: 320,
  },
  easing: {
    standard: [0.2, 0, 0, 1],
    out: [0.16, 1, 0.3, 1],
    in: [0.4, 0, 1, 1],
    spring: [0.3, 1.12, 0.5, 1],
  },
  pressScale: 0.96,
  rise: 6,
} as const;
export type MotionTokens = typeof motion;

/** Linear-gradient stops for `[ground.cool, page, ground.warm]`. */
export const gradient = { stops: [0, 0.46, 1] as readonly number[] };

export interface ThemeTokens {
  scheme: ColorScheme;
  tint: AccentTintId;
  color: SemanticColorTokens;
  spacing: SpacingTokens;
  fontSize: FontSizeTokens;
  typography: TypographyTokens;
  radius: RadiusTokens;
  elevation: ElevationTokens;
  control: ControlTokens;
  focusRing: typeof focusRing;
  motion: MotionTokens;
  gradient: typeof gradient;
}

export interface ThemeOptions {
  scheme?: ColorScheme;
  tint?: AccentTintId;
}

function shadow(height: number, radiusValue: number, lightOpacity: number, darkOpacity: number, dark: boolean, elevation: number): ShadowToken {
  return {
    shadowColor: primitive.color.black,
    shadowOffset: { width: 0, height },
    shadowOpacity: dark ? darkOpacity : lightOpacity,
    shadowRadius: radiusValue,
    elevation,
  };
}

/** Builds the semantic theme for a scheme + accent family (default NearSide blue). */
export function createTheme(options: ThemeOptions = {}): ThemeTokens {
  const dark = options.scheme === 'dark';
  const scheme: ColorScheme = dark ? 'dark' : 'light';
  // Own-property check: `in` would accept inherited names ('toString', …)
  // and crash on the missing tint entry below.
  const tint: AccentTintId =
    options.tint &&
    Object.prototype.hasOwnProperty.call(accentTints, options.tint)
      ? options.tint
      : 'nova';
  const c = primitive.color;
  const pick = (light: string, darkValue: string) => (dark ? darkValue : light);
  const page = pick(c.page, c.pageDark);
  const cell = pick(c.cell, c.cellDark);
  const accent = accentTints[tint][scheme];
  const textPrimary = pick(c.ink, c.inkDark);
  const textSecondary = pick(c.inkDim, c.inkDimDark);

  const color: SemanticColorTokens = {
    background: page,
    canvas: pick(c.canvas, c.canvasDark),
    page,
    surface: {
      primary: pick(c.page, c.cellDark),
      secondary: cell,
      inset: pick(c.inset, c.insetDark),
      sheet: pick(c.cell, c.pageDark),
      sheetCell: pick(c.page, c.cellDark),
      pressed: pick(c.cellPressed, c.insetDark),
    },
    text: {
      primary: textPrimary,
      secondary: textSecondary,
      tertiary: pick(c.inkFaint, c.inkFaintDark),
    },
    border: {
      subtle: pick(c.line, c.lineDark),
      strong: pick(c.lineStrong, c.lineStrongDark),
    },
    accent: {
      primary: accent.accent,
      pressed: accent.pressed,
      onAccent: pick(c.onAccent, c.onAccentDark),
      wash: accent.wash,
      ink: accent.ink,
    },
    voice: {
      primary: pick(c.voice, c.voiceDark),
      onVoice: pick(c.onAccent, c.onAccentDark),
      wash: pick(c.voiceWash, c.voiceWashDark),
    },
    star: {
      primary: pick(c.star, c.starDark),
      ink: pick(c.starInk, c.starInkDark),
      wash: pick(c.starWash, c.starWashDark),
    },
    amber: { primary: pick(c.amber, c.amberDark) },
    ok: {
      primary: pick(c.ok, c.okDark),
      wash: pick(c.okWash, c.okWashDark),
      mint: pick(c.mint, c.okDark),
    },
    danger: {
      primary: pick(c.danger, c.dangerDark),
      wash: pick(c.dangerWash, c.dangerWashDark),
      onDanger: pick(c.onDanger, c.onDangerDark),
    },
    ground: {
      cool: pick(c.groundCool, c.groundCoolDark),
      warm: pick(c.groundWarm, c.groundWarmDark),
    },
    hue: {
      // `models` stays NearSide blue even when another tint is picked.
      models: accentTints.nova[scheme].accent,
      conversation: pick(c.voice, c.voiceDark),
      appearance: pick(c.hueAppearance, c.starDark),
      devices: pick(c.ok, c.okDark),
      outside: pick(c.hueOutside, c.hueOutsideDark),
      data: accentTints.rose[scheme].accent,
    },
  };

  const typography: TypographyTokens = {
    title: { fontSize: 22, lineHeight: 30, fontWeight: '700', color: textPrimary },
    heading: { fontSize: 17, lineHeight: 23, fontWeight: '600', color: textPrimary },
    body: { fontSize: 16, lineHeight: 24, fontWeight: '400', color: textPrimary },
    caption: { fontSize: 13, lineHeight: 18, fontWeight: '400', color: textSecondary },
    group: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: textSecondary },
  };

  const elevation: ElevationTokens = {
    settled: { ...shadow(0, 0, 0, 0, dark, 0), shadowColor: c.transparent },
    resting: shadow(4, 6, 0.05, 0.3, dark, 1),
    lifted: shadow(6, 9, 0.08, 0.4, dark, 2),
    floating: shadow(4, 8, 0.07, 0.3, dark, 3),
    floatingRaised: shadow(8, 12, 0.11, 0.42, dark, 4),
  };

  return {
    scheme,
    tint,
    color,
    spacing,
    fontSize,
    typography,
    radius,
    elevation,
    control,
    focusRing,
    motion,
    gradient,
  };
}

export const lightTheme: ThemeTokens = createTheme({ scheme: 'light' });
export const darkTheme: ThemeTokens = createTheme({ scheme: 'dark' });
