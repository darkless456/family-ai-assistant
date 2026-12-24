import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { ThinkingLevel } from '@family-ai/plugin-sdk';
import { useTheme } from '@family-ai/shared-ui';

import { THINKING_LABELS, THINKING_LEVELS } from '../domain';

export interface ThinkingPickerProps {
  value: ThinkingLevel;
  onChange: (level: ThinkingLevel) => void;
}

/** Five-level thinking chips row (design §6); writes go straight to state. */
export function ThinkingPicker({ value, onChange }: ThinkingPickerProps) {
  const theme = useTheme();
  const styles = StyleSheet.create({
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: theme.spacing.xs,
    },
    chip: {
      minHeight: theme.control.minTouchTarget,
      justifyContent: 'center',
      paddingHorizontal: theme.spacing.md,
      borderRadius: theme.radius.pill,
      borderWidth: 1,
      borderColor: theme.color.border.subtle,
      backgroundColor: theme.color.surface.secondary,
    },
    chipSelected: {
      borderColor: theme.color.accent.primary,
      backgroundColor: theme.color.accent.wash,
    },
    chipText: {
      ...theme.typography.group,
      color: theme.color.text.secondary,
    },
    chipTextSelected: {
      color: theme.color.accent.ink,
    },
  });

  return (
    <View style={styles.row}>
      {THINKING_LEVELS.map((level) => {
        const selected = level === value;
        return (
          <Pressable
            key={level}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => onChange(level)}
            style={[styles.chip, selected && styles.chipSelected]}
          >
            <Text
              style={[styles.chipText, selected && styles.chipTextSelected]}
            >
              {THINKING_LABELS[level]}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
