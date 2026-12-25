import { useMemo, type ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useTheme } from './theme';

export interface CardProps {
  children: ReactNode;
  /** When set, the whole card is tappable with pressed feedback. */
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * Raised panel surface (dashboard cards, grouped settings sections):
 * surface.primary on the canvas ground, panel radius, resting
 * elevation, plus a hairline so the edge stays defined where the
 * ground is close in value (canvas, sheet, home gradient, dark).
 */
export function Card({ children, onPress, accessibilityLabel, style }: CardProps) {
  const theme = useTheme();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        base: {
          borderRadius: theme.radius.panel,
          backgroundColor: theme.color.surface.primary,
          borderWidth: 1,
          borderColor: theme.color.border.subtle,
          padding: theme.spacing.md,
          ...theme.elevation.resting,
        },
        pressed: { backgroundColor: theme.color.surface.pressed },
      }),
    [theme],
  );

  if (!onPress) {
    return <View style={[styles.base, style]}>{children}</View>;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      android_ripple={{
        color: theme.color.surface.pressed,
        borderless: false,
      }}
      style={({ pressed }) => [
        styles.base,
        pressed && styles.pressed,
        style,
      ]}
    >
      {children}
    </Pressable>
  );
}
