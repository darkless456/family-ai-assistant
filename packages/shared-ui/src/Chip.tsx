import { useMemo } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { useTheme } from './theme';

export interface ChipProps {
  label: string;
  selected?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}

/** Selectable pill chip (profile/model/thinking pickers, filters). */
export function Chip({
  label,
  selected = false,
  disabled = false,
  onPress,
  accessibilityLabel,
  style,
  textStyle,
}: ChipProps) {
  const theme = useTheme();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        base: {
          minHeight: theme.control.minTouchTarget,
          justifyContent: 'center',
          paddingHorizontal: theme.spacing.md,
          borderRadius: theme.radius.pill,
          borderWidth: 1,
          borderColor: theme.color.border.subtle,
          backgroundColor: theme.color.surface.secondary,
        },
        selected: {
          borderColor: theme.color.accent.primary,
          backgroundColor: theme.color.accent.wash,
        },
        pressed: { backgroundColor: theme.color.surface.pressed },
        selectedPressed: { backgroundColor: theme.color.accent.wash },
        disabled: { opacity: 0.5 },
        text: {
          ...theme.typography.group,
          color: theme.color.text.secondary,
        },
        textSelected: { color: theme.color.accent.ink },
      }),
    [theme],
  );

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      android_ripple={{
        color: theme.color.surface.pressed,
        borderless: false,
      }}
      style={({ pressed }) => [
        styles.base,
        selected && styles.selected,
        pressed &&
          !disabled &&
          (selected ? styles.selectedPressed : styles.pressed),
        disabled && styles.disabled,
        style,
      ]}
    >
      <Text
        numberOfLines={1}
        style={[styles.text, selected && styles.textSelected, textStyle]}
      >
        {label}
      </Text>
    </Pressable>
  );
}
