import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import {
  AnimatedPressable,
  AppIcon,
  FadeRise,
  IconButton,
  IconWell,
  usePressScale,
  useTheme,
} from '@family-ai/shared-ui';

export interface UpdateHintBarProps {
  versionName: string;
  sizeBytes?: number;
  /** Distance from the screen's bottom edge (owned by the shell, which knows the tab bar / composer layout). */
  bottom: number;
  /** Main body tap: open the update sheet. */
  onOpen: () => void;
  /** × tap: snooze this hint, keep the passive badge. */
  onDismiss: () => void;
}

function formatMb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Weak update hint for optional updates: a floating pill parked above
 * the tab bar (and above the chat composer on the landing tab, where
 * the tab bar is hidden). Non-modal and dismissible — tapping the
 * body opens the existing update sheet; × snoozes the bar but leaves
 * the 我的 badge in place.
 */
export function UpdateHintBar({
  versionName,
  sizeBytes,
  bottom,
  onOpen,
  onDismiss,
}: UpdateHintBarProps) {
  const theme = useTheme();
  const { pressStyle, onPressIn, onPressOut } = usePressScale(false);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        host: {
          position: 'absolute',
          left: theme.spacing.md,
          right: theme.spacing.md,
          bottom,
          zIndex: 15,
        },
        pill: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.spacing.sm,
          paddingVertical: theme.spacing.xs,
          paddingLeft: theme.spacing.sm,
          paddingRight: theme.spacing.xs,
          borderRadius: theme.radius.pill,
          borderWidth: 1,
          borderColor: theme.color.border.subtle,
          backgroundColor: theme.color.surface.primary,
          ...theme.elevation.floatingRaised,
        },
        body: {
          flex: 1,
          minHeight: theme.control.minTouchTarget,
          justifyContent: 'center',
        },
        text: {
          ...theme.typography.body,
          color: theme.color.text.primary,
        },
        sizeText: {
          ...theme.typography.body,
          color: theme.color.text.secondary,
        },
        actionText: {
          ...theme.typography.body,
          color: theme.color.accent.ink,
          fontWeight: '600',
        },
      }),
    [theme, bottom],
  );

  const label = `发现新版本 v${versionName}，点击查看更新`;

  return (
    <View style={styles.host} pointerEvents="box-none">
      <FadeRise active index={0}>
        <View style={styles.pill}>
          <IconWell backgroundColor={theme.color.accent.wash} size={32}>
            <AppIcon
              name="sparkles"
              size={17}
              color={theme.color.accent.ink}
            />
          </IconWell>
          <AnimatedPressable
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={onOpen}
            onPressIn={onPressIn}
            onPressOut={onPressOut}
            android_ripple={{
              color: theme.color.surface.pressed,
              borderless: false,
            }}
            style={[styles.body, pressStyle]}
          >
            <Text style={styles.text} numberOfLines={1}>
              {`发现新版本 v${versionName}`}
              {sizeBytes !== undefined ? (
                <Text style={styles.sizeText}>{` · ${formatMb(sizeBytes)}`}</Text>
              ) : null}
              <Text style={styles.actionText}> · 升级</Text>
            </Text>
          </AnimatedPressable>
          <IconButton
            accessibilityLabel="关闭更新提示"
            onPress={onDismiss}
            icon={
              <AppIcon
                name="x"
                size={18}
                color={theme.color.text.secondary}
              />
            }
          />
        </View>
      </FadeRise>
    </View>
  );
}
