import { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Keyboard,
  type KeyboardEvent,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  AnimatedPressable,
  AppIcon,
  Banner,
  EmptyState,
  IconButton,
  IconWell,
  LoadingState,
  Screen,
  usePressScale,
  useTheme,
} from '@family-ai/shared-ui';

import {
  NO_PROFILE_GUIDANCE,
  canSendChat,
  retryTargetIdForMessage,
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

/** Chat page (`route` slot, design §4): header + inverted list + composer. */
export function ChatScreen(props: RouteSlotProps) {
  const theme = useTheme();
  const ctx = usePluginCtx(props.ctx);
  const chat = useAiChat(ctx);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  // Last measured system keyboard height, kept after hide: the `+`
  // panel adopts it so keyboard↔panel swaps don't resize the list
  // (WeChat-style inputView swap; see Composer/AttachPanel).
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  useEffect(() => {
    const onShow = (event: KeyboardEvent): void => {
      if (event.endCoordinates.height > 0) {
        setKeyboardHeight(event.endCoordinates.height);
      }
    };
    const subscriptions = [
      Keyboard.addListener('keyboardWillShow', onShow),
      Keyboard.addListener('keyboardDidShow', onShow),
    ];
    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, []);
  const {
    pressStyle: headerPressStyle,
    pressed: headerPressed,
    onPressIn: headerPressIn,
    onPressOut: headerPressOut,
  } = usePressScale(false);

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
      <Screen ground={props.embedded ? 'transparent' : 'gradient'}>
        <EmptyState title="插件未启用" />
      </Screen>
    );
  }

  if (!chat.ready) {
    return (
      <Screen ground={props.embedded ? 'transparent' : 'gradient'}>
        <LoadingState />
      </Screen>
    );
  }

  const title = chat.activeSession?.title ?? '新对话';
  const canSend = canSendChat({
    permissionDenied: chat.permissionDenied,
    text: chat.draftText,
    attachmentCount: chat.draftAttachments.length,
    profileId: chat.selection.profileId,
    modelId: chat.selection.modelId,
    sending: chat.sending,
    pickInProgress: chat.pickProgress !== null,
  });

  const handleSend = (): void => {
    void chat.send(chat.draftText, chat.draftAttachments).then((started) => {
      if (started) {
        chat.updateDraftText('');
      }
    });
  };

  return (
    <Screen
      // Embedded in the host tab shell the fixed shell gradient shows
      // through; standalone (pushed) keeps its own gradient ground.
      ground={props.embedded ? 'transparent' : 'gradient'}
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
          <AnimatedPressable
            accessibilityRole="button"
            accessibilityLabel={`选择模型与思考深度，当前 ${shortModelName(chat.selection.modelId)}，${THINKING_LABELS[chat.selection.thinkingLevel]}`}
            onPress={() => setPickerOpen(true)}
            onPressIn={headerPressIn}
            onPressOut={headerPressOut}
            style={[
              styles.headerSelector,
              headerPressed && styles.headerSelectorPressed,
              headerPressStyle,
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
          </AnimatedPressable>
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
      <KeyboardAvoidingView
        style={styles.keyboardArea}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <FlatList
          data={invertedMessages}
          inverted
          // Anchor the newest message (index 0 of the inverted data)
          // across height changes from keyboard/panel so opening the
          // `+` panel shifts the list smoothly instead of jumping.
          maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          keyExtractor={(message) => message.id}
        renderItem={({ item }) => {
          // A user message whose reply failed/stopped carries the
          // retry badge beside it (see retryTargetIdForMessage).
          const retryTargetId = retryTargetIdForMessage(
            chat.messages,
            item.id,
          );
          return (
            <MessageBubble
              message={item}
              onRetry={(messageId) => void chat.retry(messageId)}
              retryTargetId={retryTargetId}
              sendProgress={
                item.role === 'assistant' && item.status === 'streaming'
                  ? chat.sendProgress
                  : null
              }
            />
          );
        }}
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
                  : '在下方输入问题开始对话，也可以发图片让管家帮你看；点击顶部模型名可以切换模型与思考深度。'
              }
            />
          </View>
        }
      />

      {/* Embedded in the host tab shell, reserve the host-measured
          bottom spacing below the composer (dp): the overlay tab
          bar's height, or just the safe-area inset on this tab,
          where the host hides the bar. */}
      <View
        style={
          props.embedded && props.bottomContentInset
            ? { paddingBottom: props.bottomContentInset }
            : undefined
        }
      >
        <Composer
          text={chat.draftText}
          onChangeText={chat.updateDraftText}
          canSend={canSend}
          sending={chat.sending}
          onSend={handleSend}
          onStop={chat.stop}
          onAttach={() => void chat.pickImages()}
          panelHeight={keyboardHeight > 0 ? keyboardHeight : undefined}
          attachments={chat.draftAttachments}
          onRemoveAttachment={chat.removeDraftAttachment}
          pickProgress={chat.pickProgress}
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
      />

      <ModelPickerSheet
        visible={pickerOpen}
        profiles={chat.profiles}
        selection={chat.selection}
        loadModels={chat.loadModels}
        refreshModels={chat.refreshModels}
        onConfirm={(next) => chat.updateSelection(next)}
        onClose={() => setPickerOpen(false)}
      />

    </Screen>
  );
}
