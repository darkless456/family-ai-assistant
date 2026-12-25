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

/**
 * Chat bubble with collapsible reasoning and snapshot meta line (design §6/§7).
 * Reference-style cards: assistant messages are spacious white cards
 * flush to the left (no per-message avatar — the header pill carries
 * identity), user messages are pale accent-wash bubbles flush right.
 * Reasoning stays a compact toggle (expanded text hangs off a left
 * rule instead of a nested box); model/thinking/status meta line
 * sits below the assistant card.
 */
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
      alignItems: 'flex-start',
      paddingHorizontal: theme.spacing.md,
      paddingVertical: theme.spacing.xs,
    },
    column: {
      flexShrink: 1,
      maxWidth: isUser ? '80%' : '88%',
    },
    bubble: {
      borderRadius: theme.radius.bubble,
      paddingHorizontal: theme.spacing.lg,
      paddingVertical: theme.spacing.md,
      backgroundColor: isUser
        ? theme.color.accent.wash
        : theme.color.surface.primary,
      ...(isUser
        ? {}
        : {
            borderWidth: 1,
            borderColor: theme.color.border.subtle,
            ...theme.elevation.resting,
          }),
    },
    text: {
      ...theme.typography.body,
      color: theme.color.text.primary,
    },
    reasoningWrap: {
      marginBottom: theme.spacing.sm,
    },
    // Text-link style toggle (no inset chip fill) so long assistant
    // cards stay clean; pressed tint appears only while pressed.
    reasoningToggle: {
      flexDirection: 'row',
      alignSelf: 'flex-start',
      alignItems: 'center',
      gap: theme.spacing.xs,
      minHeight: 32,
      paddingHorizontal: theme.spacing.xs,
      paddingVertical: theme.spacing.xs,
      borderRadius: theme.radius.pill,
    },
    pressed: {
      backgroundColor: theme.color.surface.pressed,
    },
    reasoningHeader: {
      ...theme.typography.group,
      color: theme.color.accent.ink,
    },
    reasoningBody: {
      marginTop: theme.spacing.sm,
      paddingLeft: theme.spacing.sm,
      borderLeftWidth: 2,
      borderLeftColor: theme.color.border.strong,
    },
    reasoningText: {
      ...theme.typography.caption,
      color: theme.color.text.secondary,
      lineHeight: 20,
    },
    meta: {
      ...theme.typography.caption,
      marginTop: theme.spacing.xs,
      paddingHorizontal: theme.spacing.xs,
      color: theme.color.text.tertiary,
    },
    errorText: {
      ...theme.typography.caption,
      color: theme.color.danger.primary,
      marginTop: theme.spacing.xs,
    },
    retryButton: {
      flexDirection: 'row',
      alignSelf: 'flex-start',
      alignItems: 'center',
      gap: theme.spacing.xs,
      minHeight: 32,
      marginTop: theme.spacing.sm,
      paddingHorizontal: theme.spacing.sm,
      paddingVertical: theme.spacing.xs,
      borderRadius: theme.radius.pill,
      backgroundColor: theme.color.danger.wash,
    },
    retryText: {
      ...theme.typography.group,
      color: theme.color.danger.primary,
    },
    streamingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.sm,
      marginTop: theme.spacing.xs,
    },
    streamingText: {
      ...theme.typography.caption,
      color: theme.color.text.secondary,
    },
  });

  // No reasoning yet while streaming: the streaming row says 思考中… instead
  // of reserving an empty reasoning box.
  const showReasoning = !isUser && !!message.reasoning;
  const isThinking =
    message.status === 'streaming' && !message.text && !!message.reasoning;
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
      <View style={styles.column}>
        <View style={styles.bubble}>
          {showReasoning ? (
            <View style={styles.reasoningWrap}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  reasoningExpanded ? '收起思考过程' : '展开思考过程'
                }
                accessibilityState={{ expanded: reasoningExpanded }}
                onPress={() => setReasoningExpanded((open) => !open)}
                hitSlop={theme.spacing.xs}
                style={({ pressed }) => [
                  styles.reasoningToggle,
                  pressed && styles.pressed,
                ]}
              >
                <AppIcon
                  name="brain"
                  size={14}
                  color={theme.color.accent.ink}
                />
                <Text style={styles.reasoningHeader}>
                  {isThinking ? '正在思考' : '思考过程'}
                </Text>
                <AppIcon
                  name={reasoningExpanded ? 'chevron-up' : 'chevron-down'}
                  size={14}
                  color={theme.color.text.secondary}
                />
              </Pressable>
              {reasoningExpanded ? (
                <View style={styles.reasoningBody}>
                  <Text style={styles.reasoningText}>{message.reasoning}</Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {message.text ? (
            <Text style={styles.text}>{message.text}</Text>
          ) : null}

          {message.status === 'streaming' ? (
            <View style={styles.streamingRow}>
              <ActivityIndicator
                size="small"
                color={theme.color.accent.primary}
              />
              <Text style={styles.streamingText}>
                {message.reasoning && !message.text ? '思考中…' : '生成中…'}
              </Text>
            </View>
          ) : null}

          {!isUser && message.error ? (
            <Text style={styles.errorText}>{message.error}</Text>
          ) : null}

          {!isUser &&
          (message.status === 'error' || message.status === 'aborted') &&
          onRetry ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="重试"
              onPress={() => onRetry(message.id)}
              style={({ pressed }) => [
                styles.retryButton,
                pressed && styles.pressed,
              ]}
            >
              <AppIcon
                name="rotate-ccw"
                size={14}
                color={theme.color.danger.primary}
              />
              <Text style={styles.retryText}>重试</Text>
            </Pressable>
          ) : null}
        </View>

        {!isUser && metaParts.length > 0 ? (
          <Text style={styles.meta}>{metaParts.join(' · ')}</Text>
        ) : null}
      </View>
    </View>
  );
}
