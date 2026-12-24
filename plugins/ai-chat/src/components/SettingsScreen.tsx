import { useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useTheme } from '@family-ai/shared-ui';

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
    sectionTitle: {
      ...theme.typography.heading,
      marginBottom: theme.spacing.sm,
    },
    caption: {
      ...theme.typography.caption,
    },
    chipsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: theme.spacing.sm,
    },
    chip: {
      minHeight: theme.control.minTouchTarget,
      justifyContent: 'center',
      paddingHorizontal: theme.spacing.md,
      borderRadius: theme.radius.pill,
      borderWidth: 1,
      borderColor: theme.color.border.subtle,
      backgroundColor: theme.color.surface.secondary,
    },
    chipSelected: {
      borderColor: theme.color.accent.primary,
      backgroundColor: theme.color.accent.wash,
    },
    chipText: {
      ...theme.typography.group,
      color: theme.color.text.secondary,
    },
    chipTextSelected: {
      color: theme.color.accent.ink,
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
    actionButton: {
      minHeight: theme.control.minTouchTarget,
      justifyContent: 'center',
      paddingHorizontal: theme.spacing.md,
      borderRadius: theme.radius.panel,
      backgroundColor: theme.color.surface.inset,
    },
    actionText: {
      ...theme.typography.group,
      color: theme.color.text.primary,
    },
    input: {
      borderWidth: 1,
      borderColor: theme.color.border.subtle,
      borderRadius: theme.radius.panel,
      backgroundColor: theme.color.surface.primary,
      paddingHorizontal: theme.spacing.md,
      paddingVertical: theme.spacing.sm,
      color: theme.color.text.primary,
      minHeight: 72,
      textAlignVertical: 'top',
    },
    dangerButton: {
      minHeight: theme.control.minTouchTarget,
      borderRadius: theme.radius.panel,
      borderWidth: 1,
      borderColor: theme.color.danger.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dangerText: {
      ...theme.typography.body,
      color: theme.color.danger.primary,
    },
  });

  if (!chat.ready) {
    return (
      <View style={styles.container}>
        <Text style={styles.caption}>正在加载…</Text>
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
      <ScrollView contentContainerStyle={styles.content}>
        <View>
          <Text style={styles.sectionTitle}>默认网关配置</Text>
          {chat.profiles.length === 0 ? (
            <Text style={styles.caption}>{NO_PROFILE_GUIDANCE}</Text>
          ) : (
            <View style={styles.chipsRow}>
              {chat.profiles.map((profile) => {
                const selected = chat.settings.profileId === profile.id;
                return (
                  <Pressable
                    key={profile.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() =>
                      chat.updateSettings({ profileId: profile.id })
                    }
                    style={[styles.chip, selected && styles.chipSelected]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        selected && styles.chipTextSelected,
                      ]}
                    >
                      {profile.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>

        <View>
          <Text style={styles.sectionTitle}>默认模型</Text>
          <View style={styles.valueRow}>
            <Text style={styles.valueText} numberOfLines={1}>
              {chat.settings.modelId ?? '未设置'}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setPickerOpen(true)}
              style={styles.actionButton}
            >
              <Text style={styles.actionText}>选择模型</Text>
            </Pressable>
          </View>
          <Text style={styles.caption}>
            新会话继承以上默认配置；已有会话的模型在聊天页顶部芯片修改。
          </Text>
        </View>

        <View>
          <Text style={styles.sectionTitle}>默认思考深度</Text>
          <ThinkingPicker
            value={chat.settings.thinkingLevel}
            onChange={(level) => chat.updateSettings({ thinkingLevel: level })}
          />
        </View>

        <View>
          <Text style={styles.sectionTitle}>系统提示词</Text>
          <TextInput
            value={chat.settings.systemPrompt ?? ''}
            onChangeText={(value) =>
              chat.updateSettings({ systemPrompt: value })
            }
            placeholder="留空则不发送系统提示"
            placeholderTextColor={theme.color.text.tertiary}
            multiline
            style={[styles.input, { fontSize: theme.typography.body.fontSize }]}
          />
          <Text style={styles.caption}>修改即时保存。</Text>
        </View>

        <View>
          <Text style={styles.sectionTitle}>聊天记录</Text>
          <Pressable
            accessibilityRole="button"
            onPress={confirmClear}
            style={styles.dangerButton}
          >
            <Text style={styles.dangerText}>清空全部会话</Text>
          </Pressable>
        </View>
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
