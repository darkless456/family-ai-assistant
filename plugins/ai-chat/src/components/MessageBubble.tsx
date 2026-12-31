import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { AppIcon, useTheme } from '@family-ai/shared-ui';

import {
  attachmentUri,
  buildMessageMeta,
  messageImages,
  shouldRenderMessageBubble,
  shouldShowRetryButton,
  streamingLabelFor,
} from '../domain';
import type { ChatStoredMessage, ImageSendProgress } from '../types';

export interface MessageBubbleProps {
  message: ChatStoredMessage;
  onRetry?: (messageId: string) => void;
  /**
   * Id of the failed assistant reply this (user) message is waiting on.
   * When set, the retry button renders beside this user bubble — the
   * message that needs (re)sending — WeChat-style, instead of beside
   * the empty error bubble. ChatScreen sets it for any user message
   * whose reply ended in error/aborted (the badge persists there,
   * WeChat-style, until the reply succeeds or is superseded).
   */
  retryTargetId?: string;
  /**
   * In-flight image send progress, set only on the streaming assistant
   * reply of an image message: local preparation shows a per-image
   * count plus a determinate bar, the gateway upload is indeterminate
   * (spinner + label) until the first delta clears it.
   */
  sendProgress?: ImageSendProgress | null;
}

/**
 * Chat bubble with collapsible reasoning and snapshot meta line (design §6/§7).
 * Reference-style cards: assistant messages are spacious white cards
 * flush to the left (no per-message avatar — the header pill carries
 * identity), user messages are pale accent-wash bubbles flush right.
 * Reasoning stays a compact toggle (expanded text hangs off a left
 * rule instead of a nested box); model/thinking/status meta line
 * sits below the assistant card. A failed/stopped reply carries its
 * retry affordance beside the originating user bubble (WeChat-style
 * red badge next to the message that failed to send/receive), not
 * inside the bubble, so the error text stays readable on its own.
 */
export function MessageBubble({
  message,
  onRetry,
  retryTargetId,
  sendProgress,
}: MessageBubbleProps) {
  const theme = useTheme();
  const isUser = message.role === 'user';
  const [reasoningExpanded, setReasoningExpanded] = useState(
    message.status === 'streaming',
  );
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  // Delayed unmount for the preview fade-out: the native Modal fade
  // finished in ~100ms and read as an instant pop on device.
  const [previewMounted, setPreviewMounted] = useState(false);
  const previewMountedRef = useRef(false);
  const previewOpacity = useSharedValue(0);
  const finishPreviewExit = useCallback(() => {
    previewMountedRef.current = false;
    setPreviewMounted(false);
  }, []);
  useEffect(() => {
    if (previewUri !== null) {
      previewMountedRef.current = true;
      setPreviewMounted(true);
      cancelAnimation(previewOpacity);
      previewOpacity.value = 0;
      previewOpacity.value = withTiming(1, {
        duration: theme.motion.duration.base,
        easing: Easing.bezier(...theme.motion.easing.standard),
      });
    } else if (previewMountedRef.current) {
      previewOpacity.value = withTiming(
        0,
        {
          duration: theme.motion.duration.quick,
          easing: Easing.bezier(...theme.motion.easing.in),
        },
        (finished) => {
          if (finished) {
            runOnJS(finishPreviewExit)();
          }
        },
      );
    }
  }, [previewUri, theme, previewOpacity, finishPreviewExit]);
  const previewAnimatedStyle = useAnimatedStyle(
    () => ({ opacity: previewOpacity.value }),
    [previewOpacity],
  );
  const images = messageImages(message);
  // Single image at natural aspect (clamped); several as a thumb grid.
  const singleImage = images.length === 1 ? images[0] : undefined;
  const singleAspect =
    singleImage?.width && singleImage?.height && singleImage.height > 0
      ? singleImage.width / singleImage.height
      : 4 / 3;
  const singleImageWidth = 176;
  const singleImageHeight = Math.round(
    Math.min(220, Math.max(96, singleImageWidth / singleAspect)),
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
    // Narrower column when the beside-bubble retry button is shown, so
    // the button keeps its own lane instead of squeezing off-screen.
    columnWithRetry: {
      maxWidth: '74%',
    },
    // flexGrow keeps this row full-width so the column's percentage
    // maxWidth resolves against the screen, not a shrink-to-fit parent
    // (which collapsed short user bubbles to one character per line).
    messageSideRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexGrow: 1,
      flexShrink: 1,
    },
    // User bubbles are right-aligned; reversing puts the retry button
    // on the bubble's outer (left) side, WeChat-style.
    messageSideRowUser: {
      flexDirection: 'row-reverse',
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
    textWithImages: {
      marginTop: theme.spacing.sm,
    },
    // Image-only bubbles hug the picture instead of the text padding.
    bubbleImagesOnly: {
      padding: theme.spacing.xs,
    },
    imagesGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: theme.spacing.xs,
    },
    gridImage: {
      width: 76,
      height: 76,
      borderRadius: theme.radius.panel,
      backgroundColor: theme.color.surface.inset,
    },
    singleImage: {
      width: singleImageWidth,
      height: singleImageHeight,
      borderRadius: theme.radius.panel,
      backgroundColor: theme.color.surface.inset,
    },
    previewOverlay: {
      flex: 1,
      justifyContent: 'center',
    },
    previewFade: {
      flex: 1,
      justifyContent: 'center',
    },
    previewScrim: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: theme.color.text.primary,
      opacity: 0.92,
    },
    previewImage: {
      width: '100%',
      height: '100%',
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
    // WeChat-style failure affordance beside the bubble: a compact pill
    // anchored to the card's outer side, vertically centred against it.
    retryButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.xs,
      minHeight: 36,
      marginLeft: theme.spacing.sm,
      paddingHorizontal: theme.spacing.sm,
      paddingVertical: theme.spacing.xs,
      borderRadius: theme.radius.pill,
      backgroundColor: theme.color.danger.wash,
    },
    // In the reversed (user) row the button sits left of the bubble, so
    // the gap belongs on its right margin instead of its left.
    retryButtonUser: {
      marginLeft: 0,
      marginRight: theme.spacing.sm,
    },
    retryBadge: {
      width: 20,
      height: 20,
      borderRadius: theme.radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.color.danger.primary,
    },
    retryBadgeText: {
      ...theme.typography.caption,
      color: theme.color.danger.onDanger,
      fontWeight: '700',
      lineHeight: 20,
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
    // Determinate preparation bar: row halves share flexGrow in
    // done:remaining proportion, avoiding measured-width math.
    progressTrack: {
      flexDirection: 'row',
      height: 4,
      borderRadius: theme.radius.pill,
      backgroundColor: theme.color.surface.inset,
      marginTop: theme.spacing.xs,
      overflow: 'hidden',
    },
    progressFill: {
      backgroundColor: theme.color.accent.primary,
    },
  });

  // No reasoning yet while streaming: the streaming row says 思考中… instead
  // of reserving an empty reasoning box.
  const showReasoning = !isUser && !!message.reasoning;
  const showRetry = shouldShowRetryButton(message, retryTargetId, !!onRetry);
  const showBubble = shouldRenderMessageBubble(message);
  const isThinking =
    message.status === 'streaming' && !message.text && !!message.reasoning;
  const metaParts = buildMessageMeta(message);
  const streamingLabel = streamingLabelFor(message, sendProgress);

  return (
    <View style={styles.row}>
      <View
        style={[
          styles.messageSideRow,
          isUser ? styles.messageSideRowUser : undefined,
        ]}
      >
        <View
          style={[
            styles.column,
            showRetry ? styles.columnWithRetry : undefined,
          ]}
        >
          {showBubble ? (
            <View
              style={[
                styles.bubble,
                images.length > 0 && !message.text
                  ? styles.bubbleImagesOnly
                  : undefined,
              ]}
            >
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

          {images.length > 0 ? (
            <View
              style={singleImage ? undefined : styles.imagesGrid}
            >
              {images.map((attachment) => {
                const uri = attachmentUri(attachment);
                return (
                  <Pressable
                    key={attachment.id}
                    accessibilityRole="button"
                    accessibilityLabel="查看图片"
                    onPress={() => setPreviewUri(uri)}
                  >
                    <Image
                      source={{ uri }}
                      style={
                        singleImage ? styles.singleImage : styles.gridImage
                      }
                      resizeMode="cover"
                      accessibilityLabel="消息图片"
                    />
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {message.text ? (
            <Text
              style={[
                styles.text,
                images.length > 0 ? styles.textWithImages : undefined,
              ]}
            >
              {message.text}
            </Text>
          ) : null}

          {message.status === 'streaming' ? (
            <>
              <View style={styles.streamingRow}>
                <ActivityIndicator
                  size="small"
                  color={theme.color.accent.primary}
                />
                <Text style={styles.streamingText}>{streamingLabel}</Text>
              </View>
              {sendProgress?.phase === 'preparing' ? (
                <View style={styles.progressTrack}>
                  <View
                    style={[
                      styles.progressFill,
                      { flex: sendProgress.done },
                    ]}
                  />
                  <View
                    style={{
                      flex: Math.max(
                        0,
                        sendProgress.total - sendProgress.done,
                      ),
                    }}
                  />
                </View>
              ) : null}
            </>
          ) : null}

            </View>
          ) : null}

          {!isUser && showBubble && metaParts.length > 0 ? (
            <Text style={styles.meta}>{metaParts.join(' · ')}</Text>
          ) : null}
        </View>

        {showRetry ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="重试"
            onPress={() => onRetry?.(retryTargetId ?? message.id)}
            hitSlop={theme.spacing.xs}
            style={({ pressed }) => [
              styles.retryButton,
              isUser && styles.retryButtonUser,
              pressed && styles.pressed,
            ]}
          >
            <View style={styles.retryBadge}>
              <Text style={styles.retryBadgeText}>!</Text>
            </View>
            <Text style={styles.retryText}>重试</Text>
          </Pressable>
        ) : null}
      </View>

      <Modal
        visible={previewMounted}
        transparent
        animationType="none"
        onRequestClose={() => setPreviewUri(null)}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="关闭图片预览"
          onPress={() => setPreviewUri(null)}
          style={styles.previewOverlay}
        >
          <Animated.View style={[styles.previewFade, previewAnimatedStyle]}>
            <View style={styles.previewScrim} />
            {previewUri ? (
              <Image
                source={{ uri: previewUri }}
                style={styles.previewImage}
                resizeMode="contain"
                accessibilityLabel="图片预览"
              />
            ) : null}
          </Animated.View>
        </Pressable>
      </Modal>
    </View>
  );
}
