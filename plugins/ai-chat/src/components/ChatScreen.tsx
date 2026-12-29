import { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  AppBar,
  AppIcon,
  Banner,
  Button,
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
    // Floating toolbar (no bar surface or hairline): the side wells
    // and the bare centered title stack sit directly on the gradient
    // ground, chat messages begin right below — floating like the
    // reference header, but without a heavy band across the top.
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.sm,
      paddingHorizontal: theme.spacing.md,
      paddingVertical: theme.spacing.sm,
    },
    // Reserved when no onBack is supplied (embedded route): keeps the
    // centered title block and the menu button in the same slots
    // instead of collapsing the left side.
    headerSpacer: {
      width: theme.control.minTouchTarget,
      minHeight: theme.control.minTouchTarget,
    },
    // Bare centered title stack (no pill chrome): the reference
    // capsule carries a persistent avatar identity — short and
    // pictorial — while a session title is variable-length text with
    // a model subtitle, so a pill squeezes it like a search field.
    // The whole stack opens the model picker; pill-shaped pressed
    // tint is the only chrome, shown on press.
    headerSelector: {
      flex: 1,
      minWidth: 0,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: theme.control.minTouchTarget,
      paddingHorizontal: theme.spacing.sm,
      borderRadius: theme.radius.pill,
    },
    headerSelectorPressed: {
      backgroundColor: theme.color.surface.pressed,
    },
    headerTitle: {
      ...theme.typography.heading,
      alignSelf: 'stretch',
      textAlign: 'center',
    },
    headerSelectorRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.xs,
      marginTop: theme.spacing.xs,
      maxWidth: '100%',
    },
    headerSelectorText: {
      ...theme.typography.caption,
      color: theme.color.text.tertiary,
      flexShrink: 1,
    },
    // Android uses adjustResize (window shrinks); iOS needs padding.
    keyboardArea: { flex: 1 },
    // Native View wrapper for the empty state (see ListEmptyComponent).
    emptyWrapper: { flex: 1 },
  });

  if (!ctx) {
    return (
      <Screen ground="gradient">
        <EmptyState title="插件未启用" />
      </Screen>
    );
  }

  if (!chat.ready) {
    return (
      <Screen ground="gradient">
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
      ground="gradient"
      bottomInset={!props.embedded}
      header={
        <View style={styles.header}>
          {props.onBack ? (
            <IconButton
              variant="well"
              accessibilityLabel="返回管家首页"
              onPress={props.onBack}
              icon={<AppIcon name="chevron-left" />}
            />
          ) : (
            <View style={styles.headerSpacer} />
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`选择模型与思考深度，当前 ${shortModelName(chat.selection.modelId)}，${THINKING_LABELS[chat.selection.thinkingLevel]}`}
            onPress={() => setPickerOpen(true)}
            style={({ pressed }) => [
              styles.headerSelector,
              pressed && styles.headerSelectorPressed,
            ]}
          >
            <Text style={styles.headerTitle} numberOfLines={1}>
              {title}
            </Text>
            <View style={styles.headerSelectorRow}>
              <Text style={styles.headerSelectorText} numberOfLines={1}>
                {`${shortModelName(chat.selection.modelId)} · ${THINKING_LABELS[chat.selection.thinkingLevel]}`}
              </Text>
              <AppIcon
                name="chevron-down"
                size={16}
                color={theme.color.text.tertiary}
              />
            </View>
          </Pressable>
          <IconButton
            variant="well"
            accessibilityLabel="会话列表"
            onPress={() => setDrawerOpen(true)}
            icon={<AppIcon name="menu" />}
          />
        </View>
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
        // Inverted-list counter-flip is cloned onto the empty element's
        // style/onLayout by VirtualizedList; EmptyState (function comp)
        // drops those props, so wrap it in a native View to receive them
        // — otherwise the empty state renders upside down.
        ListEmptyComponent={
          <View style={styles.emptyWrapper}>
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
                  : '在下方输入问题开始对话；点击顶部模型名可以切换模型与思考深度。'
              }
            />
          </View>
        }
      />

      {/* Embedded in the host tab shell, reserve the overlay tab
          bar's height below the composer (host-measured, dp). */}
      <View
        style={
          props.embedded && props.bottomContentInset
            ? { paddingBottom: props.bottomContentInset }
            : undefined
        }
      >
        <Composer
          text={composerText}
          onChangeText={setComposerText}
          canSend={canSend}
          sending={chat.sending}
          onSend={handleSend}
          onStop={chat.stop}
          onAttach={() => setAttachHint('附件功能即将推出，敬请期待。')}
        />
      </View>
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
