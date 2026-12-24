import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  Button,
  Chip,
  LoadingState,
  Section,
  TextField,
  useTheme,
} from '@family-ai/shared-ui';

import { NO_PROFILE_GUIDANCE, firstProfileId } from '../domain';
import { usePluginCtx } from '../runtime';
import type { SettingsSlotProps } from '../types';
import { useAiChat, type UseAiChatResult } from '../useAiChat';
import { ModelPickerSheet } from './ModelPickerSheet';
import { ThinkingPicker } from './ThinkingPicker';

/** Settings form body; shared by the `settings` slot and the in-chat sheet. */
export function SettingsBody({ chat }: { chat: UseAiChatResult }) {
  const theme = useTheme();
  const [pickerOpen, setPickerOpen] = useState(false);

  const styles = StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: theme.color.background,
    },
    content: {
      padding: theme.spacing.lg,
      gap: theme.spacing.lg,
    },
    caption: {
      ...theme.typography.caption,
      marginTop: theme.spacing.xs,
    },
    chipsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: theme.spacing.sm,
    },
    valueRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.md,
    },
    valueText: {
      ...theme.typography.body,
      flex: 1,
    },
  });

  if (!chat.ready) {
    return (
      <View style={styles.container}>
        <LoadingState />
      </View>
    );
  }

  const confirmClear = (): void => {
    Alert.alert('清空全部会话', '确定清空全部聊天记录吗？此操作不可恢复。', [
      { text: '取消', style: 'cancel' },
      {
        text: '清空',
        style: 'destructive',
        onPress: () => void chat.clearAllSessions(),
      },
    ]);
  };

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
      >
        <Section card title="默认网关配置">
          {chat.profiles.length === 0 ? (
            <Text style={styles.caption}>{NO_PROFILE_GUIDANCE}</Text>
          ) : (
            <View style={styles.chipsRow}>
              {chat.profiles.map((profile) => (
                <Chip
                  key={profile.id}
                  label={profile.name}
                  selected={chat.settings.profileId === profile.id}
                  onPress={() =>
                    chat.updateSettings({ profileId: profile.id })
                  }
                />
              ))}
            </View>
          )}
        </Section>

        <Section card title="默认模型">
          <View style={styles.valueRow}>
            <Text style={styles.valueText} numberOfLines={1}>
              {chat.settings.modelId ?? '未设置'}
            </Text>
            <Button
              title="选择模型"
              variant="secondary"
              onPress={() => setPickerOpen(true)}
            />
          </View>
          <Text style={styles.caption}>
            新会话继承以上默认配置；已有会话的模型在聊天页顶部芯片修改。
          </Text>
        </Section>

        <Section card title="默认思考深度">
          <ThinkingPicker
            value={chat.settings.thinkingLevel}
            onChange={(level) => chat.updateSettings({ thinkingLevel: level })}
          />
        </Section>

        <Section card title="系统提示词">
          <TextField
            value={chat.settings.systemPrompt ?? ''}
            onChangeText={(value) =>
              chat.updateSettings({ systemPrompt: value })
            }
            placeholder="留空则不发送系统提示"
            multiline
          />
          <Text style={styles.caption}>修改即时保存。</Text>
        </Section>

        <Section card title="聊天记录">
          <Button title="清空全部会话" variant="danger" onPress={confirmClear} />
        </Section>
      </ScrollView>

      <ModelPickerSheet
        visible={pickerOpen}
        profiles={chat.profiles}
        selection={{
          profileId:
            chat.settings.profileId ?? firstProfileId(chat.profiles),
          modelId: chat.settings.modelId ?? '',
          thinkingLevel: chat.settings.thinkingLevel,
        }}
        loadModels={chat.loadModels}
        onConfirm={(next) =>
          chat.updateSettings({
            profileId: next.profileId || undefined,
            modelId: next.modelId || undefined,
            thinkingLevel: next.thinkingLevel,
          })
        }
        onClose={() => setPickerOpen(false)}
      />
    </View>
  );
}

/** Plugin settings page (`settings` slot, design §4). */
export function SettingsScreen(props: SettingsSlotProps) {
  const theme = useTheme();
  const ctx = usePluginCtx(props.ctx);
  const chat = useAiChat(ctx);

  if (!ctx) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: theme.color.background,
          padding: theme.spacing.lg,
        }}
      >
        <Text style={{ ...theme.typography.body }}>插件未启用。</Text>
      </View>
    );
  }

  return <SettingsBody chat={chat} />;
}
