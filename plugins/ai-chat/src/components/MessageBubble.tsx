import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { AppIcon, useTheme } from '@family-ai/shared-ui';

import { THINKING_LABELS, shortModelName } from '../domain';
import type { ChatStoredMessage } from '../types';

export interface MessageBubbleProps {
  message: ChatStoredMessage;
  onRetry?: (messageId: string) => void;
}

const STATUS_LABELS: Record<ChatStoredMessage['status'], string> = {
  streaming: '生成中',
  done: '已完成',
  error: '失败',
  aborted: '已停止',
};

/** Chat bubble with collapsible reasoning and snapshot meta line (design §6/§7). */
export function MessageBubble({ message, onRetry }: MessageBubbleProps) {
  const theme = useTheme();
  const isUser = message.role === 'user';
  const [reasoningExpanded, setReasoningExpanded] = useState(
    message.status === 'streaming',
  );

  // Collapse reasoning once generation finishes; user toggles afterwards stick.
  useEffect(() => {
    if (message.status !== 'streaming') {
      setReasoningExpanded(false);
    }
  }, [message.status]);

  const styles = StyleSheet.create({
    row: {
      flexDirection: 'row',
      justifyContent: isUser ? 'flex-end' : 'flex-start',
      paddingHorizontal: theme.spacing.md,
      paddingVertical: theme.spacing.xs,
    },
    bubble: {
      maxWidth: '85%',
      borderRadius: theme.radius.bubble,
      paddingHorizontal: theme.spacing.md,
      paddingVertical: theme.spacing.sm,
      backgroundColor: isUser
        ? theme.color.accent.primary
        : theme.color.surface.secondary,
    },
    text: {
      ...theme.typography.body,
      color: isUser ? theme.color.accent.onAccent : theme.color.text.primary,
    },
    reasoningBox: {
      marginBottom: theme.spacing.sm,
      borderRadius: theme.radius.panel,
      backgroundColor: theme.color.surface.inset,
      padding: theme.spacing.sm,
    },
    reasoningHeader: {
      ...theme.typography.group,
      color: theme.color.text.tertiary,
    },
    reasoningHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.xs,
    },
    reasoningText: {
      ...theme.typography.caption,
      marginTop: theme.spacing.xs,
    },
    meta: {
      ...theme.typography.caption,
      marginTop: theme.spacing.xs,
      color: isUser ? theme.color.accent.onAccent : theme.color.text.tertiary,
    },
    errorText: {
      ...theme.typography.caption,
      color: theme.color.danger.primary,
      marginTop: theme.spacing.xs,
    },
    retryButton: {
      minHeight: theme.control.minTouchTarget,
      justifyContent: 'center',
      marginTop: theme.spacing.xs,
    },
    retryText: {
      ...theme.typography.group,
      color: theme.color.accent.ink,
    },
    streamingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.sm,
      marginTop: theme.spacing.xs,
    },
    streamingText: {
      ...theme.typography.caption,
    },
  });

  const showReasoningBox =
    !isUser && (message.status === 'streaming' ? true : !!message.reasoning);
  const metaParts: string[] = [];
  if (!isUser) {
    if (message.modelId) {
      metaParts.push(shortModelName(message.modelId));
    }
    if (message.thinkingLevel) {
      metaParts.push(THINKING_LABELS[message.thinkingLevel]);
    }
    metaParts.push(STATUS_LABELS[message.status]);
  }

  return (
    <View style={styles.row}>
      <View style={styles.bubble}>
        {showReasoningBox ? (
          <View style={styles.reasoningBox}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: reasoningExpanded }}
              onPress={() => setReasoningExpanded((open) => !open)}
              style={styles.retryButton}
            >
              <View style={styles.reasoningHeaderRow}>
                <Text style={styles.reasoningHeader}>思考过程</Text>
                <AppIcon
                  name={reasoningExpanded ? 'chevron-down' : 'chevron-right'}
                  size={16}
                  color={theme.color.text.tertiary}
                />
              </View>
            </Pressable>
            {reasoningExpanded ? (
              <Text style={styles.reasoningText}>
                {message.reasoning ?? ''}
              </Text>
            ) : null}
          </View>
        ) : null}

        {message.text ? (
          <Text style={styles.text}>{message.text}</Text>
        ) : null}

        {message.status === 'streaming' ? (
          <View style={styles.streamingRow}>
            <ActivityIndicator color={theme.color.accent.primary} />
            <Text style={styles.streamingText}>
              {message.reasoning && !message.text ? '思考中…' : '生成中…'}
            </Text>
          </View>
        ) : null}

        {!isUser && message.error ? (
          <Text style={styles.errorText}>{message.error}</Text>
        ) : null}

        {!isUser && metaParts.length > 0 ? (
          <Text style={styles.meta}>{metaParts.join(' · ')}</Text>
        ) : null}

        {!isUser &&
        (message.status === 'error' || message.status === 'aborted') &&
        onRetry ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => onRetry(message.id)}
            style={styles.retryButton}
          >
            <Text style={styles.retryText}>重试</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
