import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@family-ai/shared-ui';

import { formatSessionListTime, shortModelName } from '../domain';
import { usePluginCtx } from '../runtime';
import { AiChatStorage } from '../storage';
import type { ChatSession, HomeCardSlotProps } from '../types';

/** `homeCard` slot: latest session summary (design §4). Host rendering of
 * this slot lands with the host home assembler (design §10). */
export function HomeCard(props: HomeCardSlotProps) {
  const theme = useTheme();
  const ctx = usePluginCtx(props.ctx);
  const [latest, setLatest] = useState<ChatSession | null>(null);

  useEffect(() => {
    if (!ctx) {
      return;
    }
    let cancelled = false;
    const storage = new AiChatStorage(ctx.storage);
    storage
      .loadSessionIndex()
      .then((index) => {
        if (!cancelled) {
          setLatest(index[0] ?? null);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [ctx]);

  const styles = StyleSheet.create({
    card: {
      borderRadius: theme.radius.panel,
      backgroundColor: theme.color.surface.primary,
      padding: theme.spacing.md,
      ...theme.elevation.resting,
      minHeight: theme.control.minTouchTarget,
      justifyContent: 'center',
    },
    title: {
      ...theme.typography.heading,
    },
    meta: {
      ...theme.typography.caption,
      marginTop: theme.spacing.xs,
    },
  });

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        onPress={props.onPress}
        style={styles.card}
      >
        <Text style={styles.title}>
          {latest ? latest.title : '开始一次新对话'}
        </Text>
        <Text style={styles.meta}>
          {latest
            ? `${formatSessionListTime(latest.updatedAt)} · ${shortModelName(
                latest.modelId,
              )}`
            : '点按后前往 AI 聊天，与管家聊聊。'}
        </Text>
      </Pressable>
    </View>
  );
}
