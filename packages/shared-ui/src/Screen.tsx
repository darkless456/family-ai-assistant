import { useMemo, type ReactNode } from 'react';
import {
  Dimensions,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useTheme } from './theme';

/**
 * JS-only system-bar insets. A native safe-area dependency was tried and
 * dropped: its codegen output path exceeds Windows' 260-char limit in
 * this repo layout, breaking the CMake build. Android's RN core
 * constant is sourced from root window insets, so it stays exact.
 */
function systemBarInsets(): { top: number; bottom: number } {
  if (Platform.OS === 'android') {
    return { top: StatusBar.currentHeight ?? 0, bottom: 0 };
  }
  if (Platform.OS === 'ios') {
    // No core inset API; the app is portrait-locked, so classify the
    // device generation by screen height.
    const { height } = Dimensions.get('screen');
    if (height >= 1000) return { top: 24, bottom: 20 }; // iPad class
    if (height >= 852) return { top: 59, bottom: 34 }; // Dynamic Island
    if (height >= 844) return { top: 47, bottom: 34 }; // larger notch
    if (height >= 812) return { top: 44, bottom: 34 }; // original notch
    return { top: 20, bottom: 0 };
  }
  return { top: 0, bottom: 0 };
}

export interface ScreenProps {
  children: ReactNode;
  /** Optional top bar; use AppBar for the standard pattern. */
  header?: ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * Page scaffold: full-height page surface with an optional header slot.
 * Clears the system bars (edge-to-edge on modern Android, notch on
 * iOS) via systemBarInsets. Render one Screen per page — nesting two
 * would apply the insets twice.
 */
export function Screen({ children, header, style }: ScreenProps) {
  const theme = useTheme();
  const { top, bottom } = systemBarInsets();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          backgroundColor: theme.color.page,
          paddingTop: top,
          paddingBottom: bottom,
        },
      }),
    [theme, top, bottom],
  );

  return (
    <View style={[styles.container, style]}>
      {header}
      {children}
    </View>
  );
}

export interface AppBarProps {
  title: string;
  subtitle?: string;
  /** Leading slot, typically an IconButton. */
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
