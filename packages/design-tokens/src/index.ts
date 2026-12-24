/**
 * @family-ai/design-tokens — design spec single source of truth.
 * Layers: primitive (raw values, internal) -> semantic (the only layer
 * business code may use) -> component (defined inside shared-ui).
 * See docs/monorepo-conventions.md §3.
 */

const primitive = {
  color: {
    white: '#ffffff',
    black: '#000000',
    gray100: '#f5f5f5',
    gray600: '#555555',
    gray900: '#111111',
    blue600: '#2563eb',
    red600: '#dc2626',
  },
  space: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 },
  fontSize: { sm: 14, md: 16, lg: 22 },
  radius: { sm: 8, md: 12, lg: 16 },
} as const;

export interface SemanticColorTokens {
  background: string;
  surface: { primary: string; secondary: string };
  text: { primary: string; secondary: string };
  border: { subtle: string };
  accent: { primary: string };
  danger: { primary: string };
}

export interface ThemeTokens {
  color: SemanticColorTokens;
  spacing: typeof primitive.space;
  fontSize: typeof primitive.fontSize;
  radius: typeof primitive.radius;
}

export const lightTheme: ThemeTokens = {
  color: {
    background: primitive.color.white,
    surface: { primary: primitive.color.white, secondary: primitive.color.gray100 },
    text: { primary: primitive.color.gray900, secondary: primitive.color.gray600 },
    border: { subtle: primitive.color.gray100 },
    accent: { primary: primitive.color.blue600 },
    danger: { primary: primitive.color.red600 },
  },
  spacing: primitive.space,
  fontSize: primitive.fontSize,
  radius: primitive.radius,
};

export const darkTheme: ThemeTokens = {
  color: {
    background: primitive.color.black,
    surface: { primary: primitive.color.gray900, secondary: primitive.color.gray600 },
    text: { primary: primitive.color.white, secondary: primitive.color.gray100 },
    border: { subtle: primitive.color.gray600 },
    accent: { primary: primitive.color.blue600 },
    danger: { primary: primitive.color.red600 },
  },
  spacing: primitive.space,
  fontSize: primitive.fontSize,
  radius: primitive.radius,
};
