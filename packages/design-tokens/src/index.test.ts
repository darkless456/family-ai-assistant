import { describe, expect, it } from 'vitest';

import {
  accentTints,
  control,
  createTheme,
  darkTheme,
  fontSize,
  gradient,
  lightTheme,
  motion,
  radius,
  spacing,
} from './index';
import type { AccentTintId } from './index';

const TINT_IDS: AccentTintId[] = ['nova', 'sprig', 'mallow', 'pip', 'rose', 'slate'];
const HEX6 = /^#[0-9a-f]{6}$/;
const COLOR_VALUE = /^(#[0-9a-f]{6}|rgba\(\d+,\d+,\d+,[\d.]+\)|transparent)$/;

function collectStrings(value: unknown, path: string, out: Map<string, string>) {
  if (typeof value === 'string') {
    out.set(path, value);
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      collectStrings(child, `${path}.${key}`, out);
    }
  }
}

describe('createTheme defaults', () => {
  it('defaults to the light scheme with the nova tint', () => {
    const theme = createTheme();
    expect(theme.scheme).toBe('light');
    expect(theme.tint).toBe('nova');
    expect(theme.color.background).toBe(theme.color.page);
    expect(theme.color.accent.primary).toBe(accentTints.nova.light.accent);
  });

  it('lightTheme/darkTheme constants match createTheme output', () => {
    expect(lightTheme).toEqual(createTheme({ scheme: 'light' }));
    expect(darkTheme).toEqual(createTheme({ scheme: 'dark' }));
    expect(darkTheme.scheme).toBe('dark');
  });

  it('falls back to light/nova for unknown scheme or tint', () => {
    const theme = createTheme({
      scheme: 'sepia' as never,
      tint: 'nope' as never,
    });
    expect(theme.scheme).toBe('light');
    expect(theme.tint).toBe('nova');
  });
});

describe('createTheme schemes and tints', () => {
  it('dark scheme changes page, text and accent values', () => {
    const light = createTheme({ scheme: 'light' });
    const dark = createTheme({ scheme: 'dark' });
    expect(dark.color.page).not.toBe(light.color.page);
    expect(dark.color.text.primary).not.toBe(light.color.text.primary);
    expect(dark.color.text.secondary).not.toBe(light.color.text.secondary);
    expect(dark.color.accent.primary).not.toBe(light.color.accent.primary);
    expect(dark.color.accent.onAccent).not.toBe(light.color.accent.onAccent);
  });

  it('typography colors follow the scheme text colors', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const theme = createTheme({ scheme });
      expect(theme.typography.title.color).toBe(theme.color.text.primary);
      expect(theme.typography.body.color).toBe(theme.color.text.primary);
      expect(theme.typography.caption.color).toBe(theme.color.text.secondary);
      expect(theme.typography.group.color).toBe(theme.color.text.secondary);
    }
  });

  it('accent families switch the accent tokens only', () => {
    for (const tint of TINT_IDS) {
      const theme = createTheme({ tint });
      expect(theme.tint).toBe(tint);
      expect(theme.color.accent.primary).toBe(accentTints[tint].light.accent);
      expect(theme.color.accent.wash).toBe(accentTints[tint].light.wash);
      expect(theme.color.accent.ink).toBe(accentTints[tint].light.ink);
      // Fixed hues never follow the accent tint.
      expect(theme.color.hue.models).toBe(accentTints.nova.light.accent);
      expect(theme.color.hue.data).toBe(accentTints.rose.light.accent);
      expect(theme.color.voice.primary).toBe(
        createTheme({ tint: 'nova' }).color.voice.primary,
      );
    }
    const darkRose = createTheme({ scheme: 'dark', tint: 'rose' });
    expect(darkRose.color.accent.primary).toBe(accentTints.rose.dark.accent);
    expect(darkRose.color.hue.models).toBe(accentTints.nova.dark.accent);
  });

  it('every accent tint defines complete light and dark values', () => {
    expect(Object.keys(accentTints).sort()).toEqual([...TINT_IDS].sort());
    for (const tint of TINT_IDS) {
      for (const scheme of ['light', 'dark'] as const) {
        const values = accentTints[tint][scheme];
        for (const key of ['accent', 'pressed', 'wash', 'ink'] as const) {
          expect(values[key], `${tint}.${scheme}.${key}`).toMatch(COLOR_VALUE);
        }
      }
      expect(accentTints[tint].name['zh-CN']).not.toBe('');
      expect(accentTints[tint].name.en).not.toBe('');
    }
  });

  it('all semantic colors are well-formed color values in both schemes', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const colors = new Map<string, string>();
      collectStrings(createTheme({ scheme }).color, 'color', colors);
      expect(colors.size).toBeGreaterThan(20);
      for (const [path, value] of colors) {
        expect(value, path).toMatch(COLOR_VALUE);
      }
    }
  });
});

describe('token scales', () => {
  it('keeps the 4px spacing scale and its aliases monotonic', () => {
    const numeric = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => spacing[n as 1]);
    expect(numeric).toEqual([4, 8, 12, 16, 20, 24, 32, 40]);
    expect(spacing.xs).toBe(spacing[1]);
    expect(spacing.sm).toBe(spacing[2]);
    expect(spacing.md).toBe(spacing[4]);
    expect(spacing.lg).toBe(spacing[6]);
    expect(spacing.xl).toBe(spacing[7]);
    expect(spacing.xxl).toBe(spacing[8]);
  });

  it('keeps radius, font sizes and control heights ordered sensibly', () => {
    expect(radius.xs).toBeLessThan(radius.sm);
    expect(radius.sm).toBeLessThan(radius.md);
    expect(radius.md).toBeLessThan(radius.lg);
    expect(radius.pill).toBeGreaterThan(radius.lg);
    expect(radius.control).toBe(radius.sm);
    expect(radius.bubble).toBe(18);
    expect(radius.sheet).toBe(24);

    expect(fontSize.sm).toBeLessThan(fontSize.md);
    expect(fontSize.md).toBeLessThan(fontSize.lg);

    expect(control.height.sm).toBeLessThan(control.height.md);
    expect(control.height.md).toBeLessThan(control.height.lg);
    // 44pt minimum touch target (mobile rule) covers every control height.
    expect(control.minTouchTarget).toBe(44);
    expect(control.minTouchTarget).toBeGreaterThan(control.height.lg);
  });

  it('keeps motion durations ascending and gradient stops ordered', () => {
    const d = motion.duration;
    expect(d.press).toBeLessThan(d.menu);
    expect(d.menu).toBeLessThan(d.quick);
    expect(d.quick).toBeLessThan(d.base);
    expect(d.base).toBeLessThan(d.page);
    expect(motion.pressScale).toBeGreaterThan(0);
    expect(motion.pressScale).toBeLessThan(1);

    expect(gradient.stops).toHaveLength(3);
    expect(gradient.stops[0]).toBe(0);
    expect(gradient.stops[2]).toBe(1);
    expect(gradient.stops[1]).toBeGreaterThan(0);
    expect(gradient.stops[1]).toBeLessThan(1);
  });

  it('orders elevation levels and makes settled fully transparent', () => {
    const theme = createTheme();
    const levels = [
      theme.elevation.settled,
      theme.elevation.resting,
      theme.elevation.lifted,
      theme.elevation.floating,
      theme.elevation.floatingRaised,
    ];
    expect(levels.map((l) => l.elevation)).toEqual([0, 1, 2, 3, 4]);
    expect(theme.elevation.settled.shadowOpacity).toBe(0);
    expect(theme.elevation.settled.shadowColor).toBe('transparent');
    for (const level of levels.slice(1)) {
      expect(level.shadowColor).toMatch(HEX6);
      expect(level.shadowOpacity).toBeGreaterThan(0);
    }
    // Dark shadows are stronger than light ones at the same level.
    expect(darkTheme.elevation.resting.shadowOpacity).toBeGreaterThan(
      lightTheme.elevation.resting.shadowOpacity,
    );
  });

  it('shares the static scales across themes (no per-theme drift)', () => {
    expect(darkTheme.spacing).toBe(lightTheme.spacing);
    expect(darkTheme.radius).toBe(lightTheme.radius);
    expect(darkTheme.motion).toBe(lightTheme.motion);
    expect(darkTheme.control).toBe(lightTheme.control);
  });
});
