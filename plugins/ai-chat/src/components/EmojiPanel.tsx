import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@family-ai/shared-ui';

import { EMOJI_CATEGORIES } from '../emojis';

export interface EmojiPanelProps {
  /** Insert this emoji at the composer cursor. */
  onInsert: (emoji: string) => void;
}

const CELL_SIZE = 44;

/**
 * Emoji grid section of the composer `+` panel: categorized cells in
 * one scroll surface (the surrounding card is owned by AttachPanel).
 * Tapping a cell inserts the emoji at the cursor via `onInsert`; the
 * panel stays open for multiple inserts.
 */
export function EmojiPanel({ onInsert }: EmojiPanelProps) {
  const theme = useTheme();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        scroll: {
          flex: 1,
        },
        categoryTitle: {
          ...theme.typography.group,
          color: theme.color.text.tertiary,
          paddingHorizontal: theme.spacing.xs,
          paddingTop: theme.spacing.sm,
          paddingBottom: theme.spacing.xs,
        },
        grid: {
          flexDirection: 'row',
          flexWrap: 'wrap',
        },
        cell: {
          width: CELL_SIZE,
          height: CELL_SIZE,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: theme.radius.control,
        },
        cellPressed: {
          backgroundColor: theme.color.surface.pressed,
        },
        emoji: {
          fontSize: 26,
          lineHeight: 32,
        },
      }),
    [theme],
  );

  return (
    <ScrollView
      style={styles.scroll}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {EMOJI_CATEGORIES.map((category) => (
        <View key={category.label}>
          <Text style={styles.categoryTitle}>{category.label}</Text>
          <View style={styles.grid}>
            {category.emojis.map((emoji) => (
              <Pressable
                key={emoji}
                accessibilityRole="button"
                accessibilityLabel={`插入表情 ${emoji}`}
                onPress={() => onInsert(emoji)}
                style={({ pressed }) => [
                  styles.cell,
                  pressed && styles.cellPressed,
                ]}
              >
                <Text style={styles.emoji}>{emoji}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}
    </ScrollView>
  );
}
