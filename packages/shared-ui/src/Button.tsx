import { useMemo } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { AnimatedPressable, usePressScale } from './motion';
import { useTheme } from './theme';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export interface ButtonProps {
  title: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}

/**
 * Shared button (conventions §5): primary/secondary/ghost/danger, with
 * pressed/disabled/loading states from semantic tokens. Minimum 44pt target.
 */
export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  accessibilityLabel,
  style,
  textStyle,
}: ButtonProps) {
  const theme = useTheme();
  const effectiveDisabled = disabled || loading;
  const { pressStyle, pressed, onPressIn, onPressOut } =
    usePressScale(effectiveDisabled);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        base: {
          minHeight: theme.control.minTouchTarget,
          justifyContent: 'center',
          alignItems: 'center',
          paddingHorizontal: theme.spacing.md,
          borderRadius: theme.radius.control,
        },
        primary: { backgroundColor: theme.color.accent.primary },
        primaryPressed: { backgroundColor: theme.color.accent.pressed },
        secondary: {
          backgroundColor: theme.color.surface.inset,
          borderWidth: 1,
          borderColor: theme.color.border.subtle,
        },
        ghost: {},
        ghostPressed: { backgroundColor: theme.color.accent.wash },
        danger: {
          borderWidth: 1,
          borderColor: theme.color.danger.primary,
        },
        dangerPressed: { backgroundColor: theme.color.danger.wash },
        pressed: { backgroundColor: theme.color.surface.pressed },
        disabled: {
          backgroundColor: theme.color.surface.inset,
          borderWidth: 1,
          borderColor: theme.color.border.subtle,
        },
        textPrimary: {
          ...theme.typography.group,
          color: theme.color.accent.onAccent,
        },
        textSecondary: {
          ...theme.typography.group,
          color: theme.color.text.primary,
        },
        textGhost: {
          ...theme.typography.group,
          color: theme.color.accent.ink,
        },
        textDanger: {
          ...theme.typography.group,
          color: theme.color.danger.primary,
        },
        textDisabled: { color: theme.color.text.tertiary },
      }),
    [theme],
  );

  const variantStyle =
    variant === 'primary'
      ? styles.primary
      : variant === 'secondary'
        ? styles.secondary
        : variant === 'danger'
          ? styles.danger
          : styles.ghost;
  const pressedStyle =
    variant === 'primary'
      ? styles.primaryPressed
      : variant === 'ghost'
        ? styles.ghostPressed
        : variant === 'danger'
          ? styles.dangerPressed
          : styles.pressed;
  const variantTextStyle =
    variant === 'primary'
      ? styles.textPrimary
      : variant === 'secondary'
        ? styles.textSecondary
        : variant === 'danger'
          ? styles.textDanger
          : styles.textGhost;
  const rippleColor =
    variant === 'danger'
      ? theme.color.danger.wash
      : variant === 'ghost' || variant === 'primary'
        ? theme.color.accent.wash
        : theme.color.surface.pressed;
  const spinnerColor =
    variant === 'primary' && !effectiveDisabled
      ? theme.color.accent.onAccent
      : theme.color.accent.primary;

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: effectiveDisabled, busy: loading }}
      disabled={effectiveDisabled}
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      android_ripple={{ color: rippleColor, borderless: false }}
      style={[
        styles.base,
        variantStyle,
        effectiveDisabled
          ? styles.disabled
          : pressed && pressedStyle,
        pressStyle,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={spinnerColor} />
      ) : (
        <Text
          numberOfLines={1}
          style={[
            variantTextStyle,
            effectiveDisabled && styles.textDisabled,
            textStyle,
          ]}
        >
          {title}
        </Text>
      )}
    </AnimatedPressable>
  );
}
