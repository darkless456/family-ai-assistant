import { useMemo, type ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useTheme } from './theme';

export interface IconButtonProps {
  /** Icon node supplied by the caller (icon library arrives in a later step). */
  icon: ReactNode;
  accessibilityLabel: string;
  onPress?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** 44pt icon-only button with pressed feedback; an accessible label is required. */
export function IconButton({
  icon,
  accessibilityLabel,
  onPress,
  disabled = false,
  style,
}: IconButtonProps) {
  const theme = useTheme();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        base: {
          minWidth: theme.control.minTouchTarget,
          minHeight: theme.control.minTouchTarget,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: theme.radius.pill,
        },
        pressed: { backgroundColor: theme.color.surface.pressed },
        disabled: { opacity: 0.4 },
      }),
    [theme],
  );

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={theme.spacing.xs}
      android_ripple={{
        color: theme.color.surface.pressed,
        borderless: false,
      }}
      style={({ pressed }) => [
        styles.base,
        pressed && !disabled && styles.pressed,
        disabled && styles.disabled,
        style,
      ]}
    >
      {icon}
    </Pressable>
  );
}
