import { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useTheme } from '@family-ai/shared-ui';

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
    container: {
      flex: 1,
      backgroundColor: theme.color.background,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.sm,
      paddingHorizontal: theme.spacing.md,
      paddingVertical: theme.spacing.sm,
      backgroundColor: theme.color.surface.sheet,
      borderBottomWidth: 1,
      borderBottomColor: theme.color.border.subtle,
    },
    headerButton: {
      minWidth: theme.control.minTouchTarget,
      minHeight: theme.control.minTouchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerIcon: {
      ...theme.typography.heading,
      color: theme.color.text.primary,
    },
    headerTitle: {
      ...theme.typography.heading,
      flex: 1,
    },
    modelChip: {
      minHeight: theme.control.minTouchTarget,
      justifyContent: 'center',
      paddingHorizontal: theme.spacing.md,
      borderRadius: theme.radius.pill,
      backgroundColor: theme.color.accent.wash,
    },
    modelChipText: {
      ...theme.typography.group,
      color: theme.color.accent.ink,
    },
    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: theme.spacing.lg,
    },
    emptyTitle: {
      ...theme.typography.heading,
      textAlign: 'center',
    },
    emptyText: {
      ...theme.typography.body,
      color: theme.color.text.secondary,
      textAlign: 'center',
      marginTop: theme.spacing.sm,
    },
    noticeBanner: {
      marginHorizontal: theme.spacing.md,
      marginTop: theme.spacing.sm,
      padding: theme.spacing.md,
      borderRadius: theme.radius.panel,
      backgroundColor: theme.color.danger.wash,
    },
    noticeText: {
      ...theme.typography.caption,
      color: theme.color.danger.primary,
    },
    hintBanner: {
      marginHorizontal: theme.spacing.md,
      marginTop: theme.spacing.sm,
      padding: theme.spacing.md,
      borderRadius: theme.radius.panel,
      backgroundColor: theme.color.surface.inset,
    },
    hintText: {
      ...theme.typography.caption,
      color: theme.color.text.secondary,
    },
    thinkingRow: {
      paddingHorizontal: theme.spacing.md,
      paddingTop: theme.spacing.sm,
      backgroundColor: theme.color.surface.sheet,
    },
    settingsHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: theme.spacing.lg,
      paddingVertical: theme.spacing.md,
      backgroundColor: theme.color.surface.sheet,
      borderBottomWidth: 1,
      borderBottomColor: theme.color.border.subtle,
    },
    settingsTitle: {
      ...theme.typography.title,
    },
    closeText: {
      ...theme.typography.body,
      color: theme.color.accent.ink,
    },
  });

  if (!ctx) {
    return (
      <View style={styles.center}>
        <Text style={styles.emptyText}>插件未启用。</Text>
      </View>
    );
  }

  if (!chat.ready) {
    return (
      <View style={styles.center}>
        <Text style={styles.emptyText}>正在加载…</Text>
      </View>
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
    <View style={styles.container}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="会话列表"
          onPress={() => setDrawerOpen(true)}
          style={styles.headerButton}
        >
          <Text style={styles.headerIcon}>☰</Text>
        </Pressable>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {title}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="选择模型与思考深度"
          onPress={() => setPickerOpen(true)}
          style={styles.modelChip}
        >
          <Text style={styles.modelChipText} numberOfLines={1}>
            {shortModelName(chat.selection.modelId)} ·{' '}
            {THINKING_LABELS[chat.selection.thinkingLevel]}
          </Text>
        </Pressable>
      </View>

      {chat.permissionDenied ? (
        <View style={styles.noticeBanner}>
          <Text style={styles.noticeText}>
            未获得 AI 使用权限，请在宿主中授权后再试。
          </Text>
        </View>
      ) : null}
      {chat.notice ? (
        <Pressable
          accessibilityRole="button"
          onPress={chat.clearNotice}
          style={styles.noticeBanner}
        >
          <Text style={styles.noticeText}>{chat.notice}</Text>
        </Pressable>
      ) : null}
      {attachHint ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setAttachHint(null)}
          style={styles.hintBanner}
        >
          <Text style={styles.hintText}>{attachHint}</Text>
        </Pressable>
      ) : null}

      <FlatList
        data={invertedMessages}
        inverted
        keyExtractor={(message) => message.id}
        renderItem={({ item }) => (
          <MessageBubble
            message={item}
            onRetry={(messageId) => void chat.retry(messageId)}
          />
        )}
        contentContainerStyle={{ paddingVertical: theme.spacing.sm }}
        ListEmptyComponent={
          <View style={styles.center}>
            <Text style={styles.emptyTitle}>你好，我是家庭AI管家</Text>
            <Text style={styles.emptyText}>
              {chat.profilesLoaded && chat.profiles.length === 0
                ? NO_PROFILE_GUIDANCE
                : '在下方输入问题开始对话；点顶部的模型芯片可以切换模型与思考深度。'}
            </Text>
          </View>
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
        <View style={styles.container}>
          <View style={styles.settingsHeader}>
            <Text style={styles.settingsTitle}>聊天设置</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setSettingsOpen(false)}
              hitSlop={theme.spacing.sm}
            >
              <Text style={styles.closeText}>完成</Text>
            </Pressable>
          </View>
          <SettingsBody chat={chat} />
        </View>
      </Modal>
    </View>
  );
}
