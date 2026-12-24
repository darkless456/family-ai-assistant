import { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  View,
} from 'react-native';

import {
  AppBar,
  AppIcon,
  Banner,
  Button,
  Chip,
  EmptyState,
  IconButton,
  IconWell,
  LoadingState,
  Screen,
  useTheme,
} from '@family-ai/shared-ui';

import {
  NO_PROFILE_GUIDANCE,
  THINKING_LABELS,
  shortModelName,
} from '../domain';
import { usePluginCtx } from '../runtime';
import type { RouteSlotProps } from '../types';
import { useAiChat } from '../useAiChat';
import { Composer } from './Composer';
import { MessageBubble } from './MessageBubble';
import { ModelPickerSheet } from './ModelPickerSheet';
import { SessionDrawer } from './SessionDrawer';
import { SettingsBody } from './SettingsScreen';
import { ThinkingPicker } from './ThinkingPicker';

/** Chat page (`route` slot, design §4): header + inverted list + composer. */
export function ChatScreen(props: RouteSlotProps) {
  const theme = useTheme();
  const ctx = usePluginCtx(props.ctx);
  const chat = useAiChat(ctx);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [composerText, setComposerText] = useState('');
  const [attachHint, setAttachHint] = useState<string | null>(null);

  // Send-time profile validation failure opens the picker (design §5.3).
  useEffect(() => {
    if (chat.needsReselect) {
      setPickerOpen(true);
      chat.consumeNeedsReselect();
    }
  }, [chat]);

  const invertedMessages = useMemo(
    () => [...chat.messages].reverse(),
    [chat.messages],
  );

  const styles = StyleSheet.create({
    bannerWrap: {
      marginHorizontal: theme.spacing.md,
      marginTop: theme.spacing.sm,
    },
    thinkingRow: {
      paddingHorizontal: theme.spacing.md,
      paddingTop: theme.spacing.sm,
      backgroundColor: theme.color.surface.sheet,
    },
    // Android uses adjustResize (window shrinks); iOS needs padding.
    keyboardArea: { flex: 1 },
  });

  if (!ctx) {
    return (
      <Screen>
        <EmptyState title="插件未启用" />
      </Screen>
    );
  }

  if (!chat.ready) {
    return (
      <Screen>
        <LoadingState />
      </Screen>
    );
  }

  const title = chat.activeSession?.title ?? '新对话';
  const canSend =
    !chat.permissionDenied &&
    composerText.trim() !== '' &&
    chat.selection.profileId !== '' &&
    chat.selection.modelId !== '' &&
    !chat.sending;

  const handleSend = (): void => {
    void chat.send(composerText).then((started) => {
      if (started) {
        setComposerText('');
        setAttachHint(null);
      }
    });
  };

  return (
    <Screen
      header={
        <AppBar
          title={title}
          leading={
            <IconButton
              accessibilityLabel="会话列表"
              onPress={() => setDrawerOpen(true)}
              icon={<AppIcon name="menu" />}
            />
          }
          trailing={
            <Chip
              label={`${shortModelName(chat.selection.modelId)} · ${THINKING_LABELS[chat.selection.thinkingLevel]}`}
              selected
              accessibilityLabel="选择模型与思考深度"
              onPress={() => setPickerOpen(true)}
            />
          }
        />
      }
    >
      {chat.permissionDenied ? (
        <View style={styles.bannerWrap}>
          <Banner
            tone="danger"
            message="未获得 AI 使用权限，请在宿主中授权后再试。"
          />
        </View>
      ) : null}
      {chat.notice ? (
        <View style={styles.bannerWrap}>
          <Banner
            tone="danger"
            message={chat.notice}
            onPress={chat.clearNotice}
            accessibilityLabel="关闭通知"
          />
        </View>
      ) : null}
      {attachHint ? (
        <View style={styles.bannerWrap}>
          <Banner
            message={attachHint}
            onPress={() => setAttachHint(null)}
            accessibilityLabel="关闭提示"
          />
        </View>
      ) : null}

      <KeyboardAvoidingView
        style={styles.keyboardArea}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <FlatList
          data={invertedMessages}
          inverted
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          keyExtractor={(message) => message.id}
        renderItem={({ item }) => (
          <MessageBubble
            message={item}
            onRetry={(messageId) => void chat.retry(messageId)}
          />
        )}
        contentContainerStyle={{ paddingVertical: theme.spacing.sm }}
        ListEmptyComponent={
          <EmptyState
            icon={
              <IconWell backgroundColor={theme.color.voice.wash} size={56}>
                <AppIcon
                  name="message-circle"
                  size={28}
                  color={theme.color.voice.primary}
                />
              </IconWell>
            }
            title="你好，我是家庭AI管家"
            message={
              chat.profilesLoaded && chat.profiles.length === 0
                ? NO_PROFILE_GUIDANCE
                : '在下方输入问题开始对话；点顶部的模型芯片可以切换模型与思考深度。'
            }
          />
        }
      />

      <View style={styles.thinkingRow}>
        <ThinkingPicker
          value={chat.selection.thinkingLevel}
          onChange={(level) => chat.updateSelection({ thinkingLevel: level })}
        />
      </View>

      <Composer
        text={composerText}
        onChangeText={setComposerText}
        canSend={canSend}
        sending={chat.sending}
        onSend={handleSend}
        onStop={chat.stop}
        onAttach={() => setAttachHint('附件功能即将推出，敬请期待。')}
        />
      </KeyboardAvoidingView>

      <SessionDrawer
        visible={drawerOpen}
        sessions={chat.sessions}
        activeSessionId={chat.activeSessionId}
        sending={chat.sending}
        onClose={() => setDrawerOpen(false)}
        onSelect={(sessionId) => void chat.selectSession(sessionId)}
        onNew={() => chat.newSession()}
        onDelete={(sessionId) => void chat.deleteSession(sessionId)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <ModelPickerSheet
        visible={pickerOpen}
        profiles={chat.profiles}
        selection={chat.selection}
        loadModels={chat.loadModels}
        onConfirm={(next) => chat.updateSelection(next)}
        onClose={() => setPickerOpen(false)}
      />

      <Modal
        visible={settingsOpen}
        animationType="slide"
        onRequestClose={() => setSettingsOpen(false)}
      >
        <Screen
          header={
            <AppBar
              title="聊天设置"
              trailing={
                <Button
                  title="完成"
                  variant="ghost"
                  onPress={() => setSettingsOpen(false)}
                />
              }
            />
          }
        >
          <SettingsBody chat={chat} />
        </Screen>
      </Modal>
    </Screen>
  );
}
