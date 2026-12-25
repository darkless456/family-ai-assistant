import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  Button,
  LoadingState,
  Section,
  TextField,
  useTheme,
} from '@family-ai/shared-ui';

import { usePluginCtx } from '../runtime';
import type { SettingsSlotProps } from '../types';
import { useAiChat, type UseAiChatResult } from '../useAiChat';

/**
 * Settings form body; shared by the `settings` slot and the in-chat sheet.
 *
 * Gateway/model/thinking are deliberately not configured here: they are
 * per-session, changed from the chat header selector, and the last
 * confirmed choice is remembered as the new-session default (see
 * `updateSelection`). Keeping a second copy here only let the two
 * diverge. What remains is chat-wide only: the system prompt and
 * clearing history.
 */
export function SettingsBody({ chat }: { chat: UseAiChatResult }) {
  const theme = useTheme();

  const styles = StyleSheet.create({
    // Canvas ground (same as Screen) so the white section cards sit a
    // level above it — also when rendered as the standalone settings
    // slot without a Screen wrapper.
    container: {
      flex: 1,
      backgroundColor: theme.color.canvas,
    },
    content: {
      padding: theme.spacing.lg,
      gap: theme.spacing.lg,
    },
    caption: {
      ...theme.typography.caption,
      marginTop: theme.spacing.xs,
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
        <Section card title="模型与思考深度">
          <Text style={styles.caption}>
            网关、模型和思考深度在聊天页顶部点击模型名即可切换；新会话会沿用上一次的选择。
          </Text>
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
          backgroundColor: theme.color.canvas,
          padding: theme.spacing.lg,
        }}
      >
        <Text style={{ ...theme.typography.body }}>插件未启用。</Text>
      </View>
    );
  }

  return <SettingsBody chat={chat} />;
}
