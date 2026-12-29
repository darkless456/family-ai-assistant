import { useMemo, type ReactNode } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { AnimatedPressable, usePressScale } from './motion';
import { useTheme } from './theme';

export interface IconButtonProps {
  /** Icon node supplied by the caller (icon library arrives in a later step). */
  icon: ReactNode;
  accessibilityLabel: string;
  onPress?: () => void;
  disabled?: boolean;
  /**
   * `plain` (default): bare glyph, pressed tint only — for inline
   * actions (composer, sheet close).
   * `well`: soft circular tile (inset fill + hairline, no shadow) —
   * for top-bar leading/trailing actions, where a lone glyph reads
   * thin and unbalanced against the title block, but a hard bordered
   * coin would look abrupt next to bare title text.
   */
  variant?: 'plain' | 'well';
  style?: StyleProp<ViewStyle>;
}

/** 44pt icon-only button with pressed feedback; an accessible label is required. */
export function IconButton({
  icon,
  accessibilityLabel,
  onPress,
  disabled = false,
  variant = 'plain',
  style,
}: IconButtonProps) {
  const theme = useTheme();
  const { pressStyle, pressed, onPressIn, onPressOut } = usePressScale(disabled);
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
        well: {
          backgroundColor: theme.color.surface.inset,
          borderWidth: 1,
          borderColor: theme.color.border.subtle,
        },
        disabled: { opacity: 0.4 },
      }),
    [theme],
  );

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      hitSlop={theme.spacing.xs}
      android_ripple={{
        color: theme.color.surface.pressed,
        borderless: false,
      }}
      style={[
        styles.base,
        variant === 'well' && styles.well,
        pressed && !disabled && styles.pressed,
        disabled && styles.disabled,
        pressStyle,
        style,
      ]}
    >
      {icon}
    </AnimatedPressable>
  );
}
