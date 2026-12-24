import { useMemo, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { useTheme } from './theme';

export interface EmptyStateProps {
  title: string;
  message?: string;
  action?: ReactNode;
  /** Optional leading visual, typically an IconWell with an AppIcon. */
  icon?: ReactNode;
}

/** Centered empty placeholder for lists and first-run screens. */
export function EmptyState({ title, message, action, icon }: EmptyStateProps) {
  const theme = useTheme();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          padding: theme.spacing.lg,
          gap: theme.spacing.md,
        },
        title: {
          ...theme.typography.heading,
          textAlign: 'center',
        },
        message: {
          ...theme.typography.body,
          color: theme.color.text.secondary,
          textAlign: 'center',
        },
      }),
    [theme],
  );

  return (
    <View style={styles.container}>
      {icon}
      <Text style={styles.title}>{title}</Text>
      {message ? <Text style={styles.message}>{message}</Text> : null}
      {action}
    </View>
  );
}

export interface LoadingStateProps {
  message?: string;
}

/** Centered spinner placeholder while a screen loads. */
export function LoadingState({ message = '正在加载…' }: LoadingStateProps) {
  const theme = useTheme();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          padding: theme.spacing.lg,
          gap: theme.spacing.md,
        },
        message: {
          ...theme.typography.body,
          color: theme.color.text.secondary,
          textAlign: 'center',
        },
      }),
    [theme],
  );

  return (
    <View style={styles.container}>
      <ActivityIndicator color={theme.color.accent.primary} />
      <Text style={styles.message}>{message}</Text>
    </View>
  );
}
