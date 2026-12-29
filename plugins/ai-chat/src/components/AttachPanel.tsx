import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  AppIcon,
  FadeRise,
  IconWell,
  useTheme,
} from '@family-ai/shared-ui';

import { EmojiPanel } from './EmojiPanel';

export interface AttachPanelProps {
  /** Open the host image picker (相册). */
  onPickImages: () => void;
  /** Insert this emoji at the composer cursor. */
  onInsertEmoji: (emoji: string) => void;
  /** Whether the emoji grid is expanded below the function row. */
  emojiExpanded: boolean;
  /** Toggle the emoji grid (height animation is owned by Composer). */
  onToggleEmoji: () => void;
}

/** Fallback panel height before any keyboard measurement exists. */
export const DEFAULT_PANEL_HEIGHT = 280;

/**
 * WeChat-style `+` panel above the composer, height-adaptive via the
 * Composer-owned animated wrapper: collapsed (default) it fits only
 * the function row （相册 opens the image picker); tapping the 表情
 * cell expands the scrolling emoji grid (all categories) below it at
 * keyboard height.
 */
export function AttachPanel({
  onPickImages,
  onInsertEmoji,
  emojiExpanded,
  onToggleEmoji,
}: AttachPanelProps) {
  const theme = useTheme();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        panel: {
          flex: 1,
          marginHorizontal: theme.spacing.md,
          marginBottom: theme.spacing.sm,
          paddingHorizontal: theme.spacing.md,
          paddingVertical: theme.spacing.md,
          backgroundColor: theme.color.surface.primary,
          borderWidth: 1,
          borderColor: theme.color.border.subtle,
          borderRadius: theme.radius.panel,
          ...theme.elevation.floating,
        },
        functionRow: {
          flexDirection: 'row',
          gap: theme.spacing.md,
          paddingBottom: theme.spacing.md,
          marginBottom: theme.spacing.sm,
          borderBottomWidth: 1,
          borderBottomColor: theme.color.border.subtle,
        },
        // Collapsed: no divider under the lone function row.
        functionRowCollapsed: {
          paddingBottom: 0,
          marginBottom: 0,
          borderBottomWidth: 0,
        },
        functionCell: {
          width: 64,
          alignItems: 'center',
          gap: theme.spacing.xs,
        },
        // Function tiles follow the shared IconWell language (tinted
        // wash + saturated glyph; solid accent when active) — see
        // SessionDrawer/ProfileScreen wells. Press feedback is a
        // plain opacity dip, matching the composer's send action.
        cellPressed: {
          opacity: 0.85,
        },
        functionLabel: {
          ...theme.typography.caption,
          color: theme.color.text.secondary,
        },
        functionLabelActive: {
          color: theme.color.accent.ink,
        },
        emojiWrap: {
          flex: 1,
        },
      }),
    [theme],
  );

  return (
    <View style={styles.panel}>
      <View
        style={[
          styles.functionRow,
          emojiExpanded ? undefined : styles.functionRowCollapsed,
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="相册"
          onPress={onPickImages}
          style={({ pressed }) => [
            styles.functionCell,
            pressed && styles.cellPressed,
          ]}
        >
          <IconWell backgroundColor={theme.color.accent.wash} size={56}>
            <AppIcon
              name="image"
              size={28}
              color={theme.color.accent.ink}
            />
          </IconWell>
          <Text style={styles.functionLabel}>相册</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="表情"
          accessibilityState={{ expanded: emojiExpanded }}
          onPress={onToggleEmoji}
          style={({ pressed }) => [
            styles.functionCell,
            pressed && styles.cellPressed,
          ]}
        >
          <IconWell
            backgroundColor={
              emojiExpanded
                ? theme.color.accent.primary
                : theme.color.accent.wash
            }
            size={56}
          >
            <AppIcon
              name="smile"
              size={28}
              color={
                emojiExpanded
                  ? theme.color.accent.onAccent
                  : theme.color.accent.ink
              }
            />
          </IconWell>
          <Text
            style={[
              styles.functionLabel,
              emojiExpanded && styles.functionLabelActive,
            ]}
          >
            表情
          </Text>
        </Pressable>
      </View>
      {emojiExpanded ? (
        <FadeRise style={styles.emojiWrap}>
          <EmojiPanel onInsert={onInsertEmoji} />
        </FadeRise>
      ) : null}
    </View>
  );
}
