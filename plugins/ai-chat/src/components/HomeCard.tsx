import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import {
  AppIcon,
  Card,
  IconWell,
  useTheme,
} from '@family-ai/shared-ui';

import { formatSessionListTime, shortModelName } from '../domain';
import { usePluginCtx } from '../runtime';
import { AiChatStorage } from '../storage';
import type { ChatSession, HomeCardSlotProps } from '../types';

/** `homeCard` slot: latest session summary (design §4), rendered on the
 *  host dashboard (same pattern as every other plugin home card). */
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

  const styles = useMemo(
    () =>
      StyleSheet.create({
        row: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.spacing.md,
        },
        texts: { flex: 1 },
        title: {
          ...theme.typography.heading,
        },
        meta: {
          ...theme.typography.caption,
          marginTop: theme.spacing.xs,
        },
      }),
    [theme],
  );

  return (
    <Card
      onPress={props.onPress}
      accessibilityLabel="打开 AI 聊天"
    >
      <View style={styles.row}>
        <IconWell backgroundColor={theme.color.voice.wash} size={44}>
          <AppIcon
            name="message-circle"
            size={22}
            color={theme.color.voice.primary}
          />
        </IconWell>
        <View style={styles.texts}>
          <Text style={styles.title} numberOfLines={1}>
            {latest ? latest.title : '开始一次新对话'}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {latest
              ? `${formatSessionListTime(latest.updatedAt)} · ${shortModelName(
                  latest.modelId,
                )}`
              : '点按后前往 AI 聊天，与管家聊聊。'}
          </Text>
        </View>
        <AppIcon
          name="chevron-right"
          size={18}
          color={theme.color.text.tertiary}
        />
      </View>
    </Card>
  );
}
