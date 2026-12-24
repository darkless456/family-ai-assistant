import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import type { ThinkingLevel } from '@family-ai/plugin-sdk';
import { Chip, useTheme } from '@family-ai/shared-ui';

import { THINKING_LABELS, THINKING_LEVELS } from '../domain';

export interface ThinkingPickerProps {
  value: ThinkingLevel;
  onChange: (level: ThinkingLevel) => void;
}

/** Five-level thinking chips row (design §6); writes go straight to state. */
export function ThinkingPicker({ value, onChange }: ThinkingPickerProps) {
  const theme = useTheme();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        row: {
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: theme.spacing.xs,
        },
      }),
    [theme],
  );

  return (
    <View style={styles.row}>
      {THINKING_LEVELS.map((level) => (
        <Chip
          key={level}
          label={THINKING_LABELS[level]}
          selected={level === value}
          onPress={() => onChange(level)}
        />
      ))}
    </View>
  );
}
