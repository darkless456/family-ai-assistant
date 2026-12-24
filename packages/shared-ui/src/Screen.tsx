import { useMemo, type ReactNode } from 'react';
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useTheme } from './theme';

export interface ScreenProps {
  children: ReactNode;
  /** Optional top bar; use AppBar for the standard pattern. */
  header?: ReactNode;
  style?: StyleProp<ViewStyle>;
}

/** Page scaffold: full-height page surface with an optional header slot. */
export function Screen({ children, header, style }: ScreenProps) {
  const theme = useTheme();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          backgroundColor: theme.color.page,
        },
      }),
    [theme],
  );

  return (
    <View style={[styles.container, style]}>
      {header}
      {children}
    </View>
  );
}

export interface AppBarProps {
  title: string;
  subtitle?: string;
  /** Leading slot, typically an IconButton. */
  leading?: ReactNode;
  /** Trailing slot, typically an actions row or a Chip. */
  trailing?: ReactNode;
}

/** Standard page header: sheet surface, hairline, title + optional slots. */
export function AppBar({ title, subtitle, leading, trailing }: AppBarProps) {
  const theme = useTheme();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.spacing.sm,
          paddingHorizontal: theme.spacing.md,
          paddingVertical: theme.spacing.sm,
          backgroundColor: theme.color.surface.sheet,
          borderBottomWidth: 1,
          borderBottomColor: theme.color.border.subtle,
        },
        titles: { flex: 1 },
        title: {
          ...theme.typography.heading,
        },
        subtitle: {
          ...theme.typography.caption,
          marginTop: theme.spacing.xs,
        },
      }),
    [theme],
  );

  return (
    <View style={styles.container}>
      {leading}
      <View style={styles.titles}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
    </View>
  );
}
