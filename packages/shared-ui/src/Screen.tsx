import { useMemo, type ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { useTheme } from './theme';

/**
 * Native safe-area insets for overlays that render outside `Screen`
 * (Modal drawers/bottom sheets escape the page scaffold). Full pages
 * must use `Screen` instead so insets are applied exactly once;
 * plugins read insets through this hook, never the native package
 * directly (conventions §2).
 */
export function useSafeInsets() {
  return useSafeAreaInsets();
}

/**
 * Gradient page ground: diagonal cool -> page -> warm from tokens,
 * full-bleed (edges/cutout included). Used for landing and
 * conversation surfaces (host home, chat) where raised white cards
 * float over it; task/form pages use the flat canvas instead.
 * Render as a first child filling a relative parent (Screen does).
 */
export function PageGround() {
  const theme = useTheme();
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
      <Defs>
        <LinearGradient id="pageGround" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={theme.color.ground.cool} />
          <Stop
            offset={String(theme.gradient.stops[1])}
            stopColor={theme.color.page}
          />
          <Stop offset="1" stopColor={theme.color.ground.warm} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill="url(#pageGround)" />
    </Svg>
  );
}

export interface ScreenProps {
  children: ReactNode;
  /** Optional top bar; use AppBar for the standard pattern. */
  header?: ReactNode;
  /**
   * Page ground: flat `canvas` (default, task/form pages), the
   * `gradient` PageGround (home landing, chat conversation), or
   * `transparent` (no fill — the host shell paints one fixed gradient
   * behind its tab pages, so tab switches crossfade content over a
   * stationary ground instead of repainting two page gradients).
   * The ground always bleeds edge-to-edge; only content is inset.
   */
  ground?: 'canvas' | 'gradient' | 'transparent';
  /**
   * Apply the bottom safe-area inset to content (default true).
   * Pages embedded in a host shell that owns the bottom chrome
   * (bottom tab bar) pass false so the inset is applied once, by
   * the shell, instead of leaving a blank band above the bar.
   */
  bottomInset?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Page scaffold: full-height page surface with an optional header slot.
 * Default ground is the flat `canvas` token so raised
 * `surface.primary` cards read as a level above it (on pure `page`
 * they were white on white). `ground="gradient"` swaps in the
 * PageGround gradient for landing/conversation surfaces (host home,
 * chat) where white cards float over a soft cool->warm wash; task
 * and form pages (settings, gallery) stay on flat canvas.
 * Clears the system bars / display cutout with the native safe-area
 * insets (iOS safeAreaInsets; Android window insets, incl. gesture or
 * 3-button navigation). Requires a SafeAreaProvider ancestor — the
 * host app mounts one at the root. Render one Screen per page —
 * nesting two would apply the insets twice.
 *
 * Known tradeoff (accepted 2026-12-25): this dep's Android codegen
 * CMake object paths reach ~294 chars in this repo layout, exceeding
 * Windows' 260-char MAX_PATH — Windows Android builds break; build
 * Android on macOS/Linux. iOS unaffected.
 */
export function Screen({
  children,
  header,
  ground = 'canvas',
  bottomInset = true,
  style,
}: ScreenProps) {
  const theme = useTheme();
  const insets = useSafeInsets();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        // Root carries the ground edge-to-edge (no padding), so a
        // gradient fills the full display incl. system-bar areas;
        // the inner content view alone is inset by the safe area.
        container: {
          flex: 1,
          backgroundColor:
            ground === 'transparent' ? 'transparent' : theme.color.canvas,
        },
        content: {
          flex: 1,
          paddingTop: insets.top,
          paddingBottom: bottomInset ? insets.bottom : 0,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      }),
    [theme, insets, bottomInset, ground],
  );

  return (
    <View style={[styles.container, style]}>
      {ground === 'gradient' ? <PageGround /> : null}
      <View style={styles.content}>
        {header}
        {children}
      </View>
    </View>
  );
}

export interface AppBarProps {
  title: string;
  subtitle?: string;
  /** Leading slot, typically a `well` IconButton (back action). */
  leading?: ReactNode;
  /** Trailing slot, typically an actions row or a Chip. */
  trailing?: ReactNode;
}

/** Standard page header: sheet surface, hairline, title + optional slots. */
export function AppBar({ title, subtitle, leading, trailing }: AppBarProps) {
  const theme = useTheme();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.spacing.sm,
          paddingHorizontal: theme.spacing.md,
          paddingVertical: theme.spacing.sm,
          backgroundColor: theme.color.surface.sheet,
          borderBottomWidth: 1,
          borderBottomColor: theme.color.border.subtle,
        },
        titles: { flex: 1, minWidth: 0 },
        title: {
          ...theme.typography.heading,
        },
        subtitle: {
          ...theme.typography.caption,
          marginTop: theme.spacing.xs,
        },
      }),
    [theme],
  );

  return (
    <View style={styles.container}>
      {leading}
      <View style={styles.titles}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
    </View>
  );
}
