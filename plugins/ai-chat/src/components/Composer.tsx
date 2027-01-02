import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import type { StoredAttachment } from '@family-ai/plugin-sdk';
import {
  AnimatedPressable,
  AppIcon,
  IconButton,
  TextField,
  usePressScale,
  useReduceMotion,
  useTheme,
} from '@family-ai/shared-ui';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { attachmentUri, insertAtSelection } from '../domain';
import type { AttachmentProgress } from '../types';
import { AttachPanel, DEFAULT_PANEL_HEIGHT } from './AttachPanel';

export interface ComposerProps {
  text: string;
  onChangeText: (text: string) => void;
  canSend: boolean;
  sending: boolean;
  onSend: () => void;
  onStop: () => void;
  /** Pick images into the draft (host library picker), from the `+` panel. */
  onAttach?: () => void;
  /**
   * Height the expanded `+` panel should occupy — the measured
   * keyboard height. The collapsed panel instead fits its function
   * row. Falls back to the panel's own default when unmeasured.
   */
  panelHeight?: number;
  /** Draft images shown as a removable thumbnail strip. */
  attachments?: readonly StoredAttachment[];
  onRemoveAttachment?: (attachmentId: string) => void;
  /** Batch progress while picked images are compressed/stored. */
  pickProgress?: AttachmentProgress | null;
}

const MAX_INPUT_HEIGHT = 120;
const THUMB_SIZE = 56;

/**
 * Floating pill input (reference-style): a raised white capsule
 * hovering over the conversation ground with a single `+` action at
 * the left and a circular send/stop action at the right. The pill
 * stays pill shaped for one line and softens to bubble radius once
 * the text wraps multiline; side actions stay vertically centered
 * in the grown pill instead of hugging its bottom edge.
 * Draft image thumbnails sit in a strip above the pill. Tapping `+`
 * toggles a WeChat-style panel (AttachPanel: 相册 + emoji grid) that
 * takes the keyboard's place; tapping the input closes it and brings
 * the keyboard back, picking images or sending also closes it, and
 * emoji taps insert at the cursor without closing it.
 */
export function Composer({
  text,
  onChangeText,
  canSend,
  sending,
  onSend,
  onStop,
  onAttach,
  panelHeight,
  attachments,
  onRemoveAttachment,
  pickProgress,
}: ComposerProps) {
  const theme = useTheme();
  const minHeight = theme.control.minTouchTarget;
  // Drive the multiline height explicitly: RN's intrinsic auto-grow keeps
  // the grown height after the text is cleared programmatically on send,
  // so the box used to stay multi-line tall with only the placeholder in it.
  const [inputHeight, setInputHeight] = useState<number>(minHeight);
  // Panel stays mounted during its exit animation; height runs on the
  // shared motion tokens (enter: base/easing.out, exit: quick/
  // easing.in, reduced motion: instant) like Sheet/FadeRise.
  const [panelMounted, setPanelMounted] = useState(false);
  const [emojiExpanded, setEmojiExpanded] = useState(false);
  const reduceMotion = useReduceMotion();
  const panelHeightValue = useSharedValue(0);
  // Adaptive panel height: collapsed fits just the function row
  // (panel padding + 56 tile + gap + caption line, per AttachPanel
  // layout); expanded takes the measured keyboard height.
  const collapsedPanelHeight =
    theme.spacing.md * 2 +
    56 +
    theme.spacing.xs +
    theme.typography.caption.lineHeight;
  const panelTargetHeight =
    (emojiExpanded
      ? (panelHeight ?? DEFAULT_PANEL_HEIGHT)
      : collapsedPanelHeight) + theme.spacing.sm;
  // Reopening the panel always starts with emoji collapsed.
  useEffect(() => {
    if (!panelMounted) {
      setEmojiExpanded(false);
    }
  }, [panelMounted]);
  useEffect(() => {
    if (!panelMounted) {
      return;
    }
    panelHeightValue.value = withTiming(panelTargetHeight, {
      duration: reduceMotion ? 0 : theme.motion.duration.base,
      easing: Easing.bezier(...theme.motion.easing.out),
    });
  }, [panelMounted, panelTargetHeight, reduceMotion, panelHeightValue, theme]);
  const panelAnimatedStyle = useAnimatedStyle(
    () => ({ height: panelHeightValue.value }),
    [panelHeightValue],
  );
  const closePanel = (): void => {
    if (!panelMounted) {
      return;
    }
    panelHeightValue.value = withTiming(
      0,
      {
        duration: reduceMotion ? 0 : theme.motion.duration.quick,
        easing: Easing.bezier(...theme.motion.easing.in),
      },
      (finished) => {
        if (finished) {
          runOnJS(setPanelMounted)(false);
        }
      },
    );
  };
  // Cursor tracked (not controlled) for emoji-at-caret inserts:
  // passing a controlled `selection` back into the TextInput breaks
  // its native multiline height measurement (onContentSizeChange
  // stops reporting growing content), so the input stays uncontrolled
  // and this ref is updated from onSelectionChange/insertEmoji only.
  const selectionRef = useRef({ start: 0, end: 0 });
  // Both side actions stay mounted (left `+`, right send/stop) so the
  // pill keeps its symmetric layout; the send circle greys out while
  // there is nothing sendable instead of appearing/disappearing.
  // One shared press scale for whichever circular action is mounted
  // (send while idle, stop while streaming).
  const {
    pressStyle: actionPressStyle,
    pressed: actionPressed,
    onPressIn: actionPressIn,
    onPressOut: actionPressOut,
  } = usePressScale(!sending && !canSend);

  useEffect(() => {
    if (text === '') {
      setInputHeight(minHeight);
      selectionRef.current = { start: 0, end: 0 };
    }
  }, [text, minHeight]);

  const togglePanel = (): void => {
    if (sending || pickProgress) {
      return;
    }
    if (!panelMounted) {
      // Panel takes the keyboard's place above the composer; tapping
      // the input (onFocus below) swaps back to the keyboard. Height
      // animates to the target in the effect above.
      Keyboard.dismiss();
      setPanelMounted(true);
    } else {
      closePanel();
    }
  };

  const insertEmoji = (emoji: string): void => {
    const result = insertAtSelection(
      text,
      emoji,
      selectionRef.current.start,
      selectionRef.current.end,
    );
    onChangeText(result.text);
    selectionRef.current = { start: result.cursor, end: result.cursor };
  };

  const handleSend = (): void => {
    closePanel();
    onSend();
  };

  const handleAttach = (): void => {
    closePanel();
    onAttach?.();
  };

  // Single-line test must tolerate Android 15's larger measured line
  // box (locale-preferred line height / elegant text height raise the
  // one-line content height well past the old +2dp slack, which flipped
  // the input to top gravity and lost vertical centering of the
  // placeholder). Two lines at token metrics already exceed this bound
  // (2*24+20 padding = 68dp); one line stays below it on both metrics.
  const isSingleLine =
    inputHeight < minHeight + theme.typography.body.lineHeight;

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flexDirection: 'row',
          // Centered (not flex-end): when the input grows multiline,
          // the side actions stay mid-box instead of sinking to the
          // bottom edge away from the first text line.
          alignItems: 'center',
          gap: theme.spacing.sm,
          marginHorizontal: theme.spacing.md,
          marginBottom: theme.spacing.sm,
          // Symmetric xs inset: each 44dp action sits 4dp from the
          // pill edge (the `+` glyph reads inset further only
          // because it is centered in its touch box).
          paddingLeft: theme.spacing.xs,
          paddingRight: theme.spacing.xs,
          paddingVertical: theme.spacing.xs,
          backgroundColor: theme.color.surface.primary,
          borderWidth: 1,
          borderColor: theme.color.border.subtle,
          // Pill while single-line, softer rect once it wraps.
          borderRadius: isSingleLine
            ? theme.radius.pill
            : theme.radius.bubble,
          ...theme.elevation.floating,
        },
        input: {
          flex: 1,
          // Borderless on the pill surface; `height` (from
          // onContentSizeChange) grows up to MAX_INPUT_HEIGHT. The
          // primary fill matches the container so no seam shows.
          height: inputHeight,
          minHeight,
          maxHeight: MAX_INPUT_HEIGHT,
          backgroundColor: theme.color.surface.primary,
          borderWidth: 0,
          // No horizontal padding: TextField's standalone md inset
          // would duplicate the pill's own padding + side actions +
          // gap, wasting 16dp on each side of the text.
          paddingHorizontal: 0,
          // Vertically center single-line text in the min-height box.
          // TextField's multiline defaults (top-aligned, 8dp vertical
          // padding) left the 24dp line box off-center in the 44dp
          // box, and Android's default font padding pushed CJK
          // glyphs further down in the emulator. Symmetric padding
          // makes the line box fill the single-line height exactly
          // (44 = 24 + 2*10), centering it regardless of gravity
          // support; includeFontPadding:false (Android-only, ignored
          // on iOS) drops the extra font-metrics padding. Center
          // gravity for one line, top-aligned once wrapped. Android
          // 15's locale/elegant line-height changes are opted out in
          // styles.xml, and isSingleLine above tolerates any residual
          // measured-height drift.
          paddingVertical: Math.max(
            0,
            (minHeight - theme.typography.body.lineHeight) / 2,
          ),
          includeFontPadding: false,
          textAlignVertical: isSingleLine ? 'center' : 'top',
        },
        // Circular arrow send, always mounted opposite the `+`
        // action; greyed (sendButtonDisabled) while not sendable.
        actionButton: {
          width: theme.control.minTouchTarget,
          height: theme.control.minTouchTarget,
          borderRadius: theme.radius.pill,
          alignItems: 'center',
          justifyContent: 'center',
        },
        sendButton: { backgroundColor: theme.color.accent.primary },
        sendButtonDisabled: { backgroundColor: theme.color.surface.inset },
        // Stop shares the circle slot on a neutral inset fill with a
        // square glyph, so idle↔streaming swaps keep one geometry
        // without the alarming solid-red disc.
        stopButton: { backgroundColor: theme.color.surface.inset },
        actionPressed: { opacity: 0.85 },
        // Height-animated panel host: clips the panel while its
        // height runs 0↔target so the list moves with it smoothly.
        panelWrap: {
          overflow: 'hidden',
        },
        attachmentStrip: {
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: theme.spacing.sm,
          marginHorizontal: theme.spacing.md,
          marginBottom: theme.spacing.sm,
        },
        thumbWrap: {
          width: THUMB_SIZE,
          height: THUMB_SIZE,
        },
        thumb: {
          width: THUMB_SIZE,
          height: THUMB_SIZE,
          borderRadius: theme.radius.panel,
          backgroundColor: theme.color.surface.inset,
          borderWidth: 1,
          borderColor: theme.color.border.subtle,
        },
        thumbRemove: {
          position: 'absolute',
          top: -theme.spacing.xs,
          right: -theme.spacing.xs,
          width: 20,
          height: 20,
          borderRadius: theme.radius.pill,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: theme.color.text.primary,
        },
        pickProgressWrap: {
          marginHorizontal: theme.spacing.md,
          marginBottom: theme.spacing.sm,
          gap: theme.spacing.xs,
        },
        pickProgressRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.spacing.sm,
        },
        pickProgressText: {
          ...theme.typography.caption,
          color: theme.color.text.secondary,
        },
        // Determinate bar: halves share flexGrow in done:remaining
        // proportion, avoiding measured-width math.
        progressTrack: {
          flexDirection: 'row',
          height: 4,
          borderRadius: theme.radius.pill,
          backgroundColor: theme.color.surface.inset,
          overflow: 'hidden',
        },
        progressFill: {
          backgroundColor: theme.color.accent.primary,
        },
      }),
    [theme, inputHeight, minHeight, isSingleLine],
  );

  return (
    <View>
      {attachments && attachments.length > 0 ? (
        <View style={styles.attachmentStrip}>
          {attachments.map((attachment) => (
            <View key={attachment.id} style={styles.thumbWrap}>
              <Image
                source={{ uri: attachmentUri(attachment) }}
                style={styles.thumb}
                accessibilityLabel="已选图片"
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="移除图片"
                hitSlop={theme.spacing.xs}
                onPress={() => onRemoveAttachment?.(attachment.id)}
                style={styles.thumbRemove}
              >
                <AppIcon
                  name="x"
                  size={12}
                  color={theme.color.surface.primary}
                />
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}
      {pickProgress ? (
        <View style={styles.pickProgressWrap}>
          <View style={styles.pickProgressRow}>
            <ActivityIndicator
              size="small"
              color={theme.color.accent.primary}
            />
            <Text style={styles.pickProgressText}>
              {`正在处理图片 ${pickProgress.done}/${pickProgress.total}…`}
            </Text>
          </View>
          <View style={styles.progressTrack}>
            <View
              style={[styles.progressFill, { flex: pickProgress.done }]}
            />
            <View
              style={{
                flex: Math.max(0, pickProgress.total - pickProgress.done),
              }}
            />
          </View>
        </View>
      ) : null}
      {panelMounted ? (
        <Animated.View style={[styles.panelWrap, panelAnimatedStyle]}>
          <AttachPanel
            emojiExpanded={emojiExpanded}
            onToggleEmoji={() => setEmojiExpanded((open) => !open)}
            onPickImages={handleAttach}
            onInsertEmoji={insertEmoji}
          />
        </Animated.View>
      ) : null}
      <View style={styles.container}>
        <IconButton
          accessibilityLabel="更多功能"
          disabled={sending || !!pickProgress}
          onPress={togglePanel}
          icon={
            <AppIcon
              name="plus"
              color={
                panelMounted
                  ? theme.color.accent.ink
                  : theme.color.text.secondary
              }
            />
          }
        />
        <TextField
          value={text}
          onChangeText={onChangeText}
          placeholder="问问管家…"
          multiline
          editable={!sending}
          onFocus={closePanel}
          onSelectionChange={(event) => {
            selectionRef.current = event.nativeEvent.selection;
          }}
          onContentSizeChange={(event) => {
            // contentSize.height includes the vertical padding, so it can
            // drive the box height directly (clamped to the composer
            // range). No stale-text guard: the clamp alone handles the
            // shrink back to one line when text is cleared on send
            // (the effect above also resets height in that case).
            const next = Math.min(
              MAX_INPUT_HEIGHT,
              Math.max(minHeight, event.nativeEvent.contentSize.height),
            );
            setInputHeight(next);
          }}
          style={styles.input}
        />
        {sending ? (
          <AnimatedPressable
            accessibilityRole="button"
            accessibilityLabel="停止生成"
            onPress={onStop}
            onPressIn={actionPressIn}
            onPressOut={actionPressOut}
            style={[
              styles.actionButton,
              styles.stopButton,
              actionPressed && styles.actionPressed,
              actionPressStyle,
            ]}
          >
            <AppIcon
              name="square"
              size={18}
              color={theme.color.danger.primary}
            />
          </AnimatedPressable>
        ) : (
          <AnimatedPressable
            accessibilityRole="button"
            accessibilityLabel="发送"
            accessibilityState={{ disabled: !canSend }}
            disabled={!canSend}
            onPress={handleSend}
            onPressIn={actionPressIn}
            onPressOut={actionPressOut}
            style={[
              styles.actionButton,
              canSend ? styles.sendButton : styles.sendButtonDisabled,
              actionPressed && canSend && styles.actionPressed,
              actionPressStyle,
            ]}
          >
            <AppIcon
              name="arrow-up"
              size={22}
              color={
                canSend
                  ? theme.color.accent.onAccent
                  : theme.color.text.tertiary
              }
            />
          </AnimatedPressable>
        )}
      </View>
    </View>
  );
}
