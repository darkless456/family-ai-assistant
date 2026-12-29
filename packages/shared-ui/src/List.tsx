import { useMemo, type ReactNode } from 'react';
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { Card } from './Card';
import { AppIcon } from './Icon';
import { AnimatedPressable, usePressScale } from './motion';
import { useTheme } from './theme';

export interface SectionProps {
  title?: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Wrap content in a grouped Card surface (settings/list pages). */
  card?: boolean;
}

/** Grouped section: small group header above stacked rows/content. */
export function Section({ title, children, style, card = false }: SectionProps) {
  const theme = useTheme();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: { gap: theme.spacing.sm },
        title: {
          ...theme.typography.group,
          paddingHorizontal: theme.spacing.xs,
        },
      }),
    [theme],
  );

  return (
    <View style={[styles.container, style]}>
      {title ? <Text style={styles.title}>{title}</Text> : null}
      {card ? <Card>{children}</Card> : children}
    </View>
  );
}

export interface ListRowProps {
  title: string;
  subtitle?: string;
  leading?: ReactNode;
  /** Defaults to a chevron when the row is tappable. */
  trailing?: ReactNode;
  onPress?: () => void;
  selected?: boolean;
  disabled?: boolean;
  destructive?: boolean;
  /** Suppress the default trailing chevron on tappable rows. */
  hideChevron?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

/** Grouped-list cell: secondary surface, 44pt minimum, pressed/selected states. */
export function ListRow({
  title,
  subtitle,
  leading,
  trailing,
  onPress,
  selected = false,
  disabled = false,
  destructive = false,
  hideChevron = false,
  accessibilityLabel,
  style,
}: ListRowProps) {
  const theme = useTheme();
  const { pressStyle, pressed, onPressIn, onPressOut } = usePressScale(disabled);
  const styles = useMemo(
    () =>
      StyleSheet.create({
        base: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.spacing.md,
          minHeight: theme.control.minTouchTarget,
          paddingHorizontal: theme.spacing.md,
          paddingVertical: theme.spacing.sm,
          borderRadius: theme.radius.panel,
          backgroundColor: theme.color.surface.secondary,
        },
        selected: { backgroundColor: theme.color.accent.wash },
        pressed: { backgroundColor: theme.color.surface.pressed },
        disabled: { opacity: 0.5 },
        texts: { flex: 1 },
        title: { ...theme.typography.body },
        titleDestructive: { color: theme.color.danger.primary },
        subtitle: {
          ...theme.typography.caption,
          marginTop: theme.spacing.xs,
        },
      }),
    [theme],
  );

  const content = (
    <>
      {leading}
      <View style={styles.texts}>
        <Text
          style={[styles.title, destructive && styles.titleDestructive]}
          numberOfLines={1}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing ??
        (onPress && !hideChevron ? (
          <AppIcon
            name="chevron-right"
            size={18}
            color={theme.color.text.tertiary}
          />
        ) : null)}
    </>
  );

  if (!onPress) {
    return (
      <View
        style={[
          styles.base,
          selected && styles.selected,
          disabled && styles.disabled,
          style,
        ]}
      >
        {content}
      </View>
    );
  }

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      android_ripple={{
        color: theme.color.surface.pressed,
        borderless: false,
      }}
      style={[
        styles.base,
        selected && styles.selected,
        pressed && !disabled && styles.pressed,
        disabled && styles.disabled,
        pressStyle,
        style,
      ]}
    >
      {content}
    </AnimatedPressable>
  );
}
