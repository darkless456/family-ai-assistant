import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AnimatedPressable, usePressScale } from './motion';
import { useTheme } from './theme';

export type BannerTone = 'info' | 'danger' | 'success';

export interface BannerProps {
  message: string;
  tone?: BannerTone;
  /** When set, the whole banner is tappable (e.g. tap to dismiss). */
  onPress?: () => void;
  accessibilityLabel?: string;
}

/** Inline notice banner; margin is owned by the caller. */
export function Banner({
  message,
  tone = 'info',
  onPress,
  accessibilityLabel,
}: BannerProps) {
  const theme = useTheme();
  const { pressStyle, onPressIn, onPressOut } = usePressScale(!onPress);
  const styles = useMemo(
    () =>
      StyleSheet.create({
        base: {
          padding: theme.spacing.md,
          borderRadius: theme.radius.panel,
          // Hairline keeps the tone wash defined on canvas/gradient grounds.
          borderWidth: 1,
          borderColor: theme.color.border.subtle,
        },
        info: { backgroundColor: theme.color.surface.inset },
        danger: { backgroundColor: theme.color.danger.wash },
        success: { backgroundColor: theme.color.ok.wash },
        text: { ...theme.typography.caption },
        textInfo: { color: theme.color.text.secondary },
        textDanger: { color: theme.color.danger.primary },
        textSuccess: { color: theme.color.ok.primary },
      }),
    [theme],
  );

  const toneStyle =
    tone === 'danger' ? styles.danger : tone === 'success' ? styles.success : styles.info;
  const toneTextStyle =
    tone === 'danger'
      ? styles.textDanger
      : tone === 'success'
        ? styles.textSuccess
        : styles.textInfo;

  if (!onPress) {
    return (
      <View style={[styles.base, toneStyle]}>
        <Text style={[styles.text, toneTextStyle]}>{message}</Text>
      </View>
    );
  }

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? message}
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      android_ripple={{
        color: theme.color.surface.pressed,
        borderless: false,
      }}
      style={[styles.base, toneStyle, pressStyle]}
    >
      <Text style={[styles.text, toneTextStyle]}>{message}</Text>
    </AnimatedPressable>
  );
}
