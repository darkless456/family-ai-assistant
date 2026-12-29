import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  AnimatedPressable,
  AppIcon,
  IconButton,
  TextField,
  usePressScale,
  useTheme,
} from '@family-ai/shared-ui';

export interface ComposerProps {
  text: string;
  onChangeText: (text: string) => void;
  canSend: boolean;
  sending: boolean;
  onSend: () => void;
  onStop: () => void;
  /** Attachment placeholder; real sending lands in P1 (design §11). */
  onAttach?: () => void;
}

const MAX_INPUT_HEIGHT = 120;

/**
 * Floating pill input (reference-style): a raised white capsule
 * hovering over the conversation ground with attach at the left and
 * a circular send/stop action at the right. The pill stays pill
 * shaped for one line and softens to bubble radius once the text
 * wraps multiline; attach/send stay anchored to the bottom edge.
 */
export function Composer({
  text,
  onChangeText,
  canSend,
  sending,
  onSend,
  onStop,
  onAttach,
}: ComposerProps) {
  const theme = useTheme();
  const minHeight = theme.control.minTouchTarget;
  // Drive the multiline height explicitly: RN's intrinsic auto-grow keeps
  // the grown height after the text is cleared programmatically on send,
  // so the box used to stay multi-line tall with only the placeholder in it.
  const [inputHeight, setInputHeight] = useState<number>(minHeight);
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
    }
  }, [text, minHeight]);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flexDirection: 'row',
          alignItems: 'flex-end',
          gap: theme.spacing.sm,
          marginHorizontal: theme.spacing.md,
          marginBottom: theme.spacing.sm,
          paddingLeft: theme.spacing.sm,
          paddingRight: theme.spacing.xs,
          paddingVertical: theme.spacing.xs,
          backgroundColor: theme.color.surface.primary,
          borderWidth: 1,
          borderColor: theme.color.border.subtle,
          // Pill while single-line, softer rect once it wraps.
          borderRadius:
            inputHeight <= minHeight + 2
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
        },
        actionButton: {
          width: theme.control.minTouchTarget,
          height: theme.control.minTouchTarget,
          borderRadius: theme.radius.pill,
          alignItems: 'center',
          justifyContent: 'center',
        },
        sendButton: { backgroundColor: theme.color.accent.primary },
        sendButtonDisabled: { backgroundColor: theme.color.surface.inset },
        stopButton: { backgroundColor: theme.color.danger.primary },
        actionPressed: { opacity: 0.85 },
      }),
    [theme, inputHeight, minHeight],
  );

  return (
    <View style={styles.container}>
      <IconButton
        accessibilityLabel="添加附件（即将推出）"
        onPress={onAttach}
        icon={
          <AppIcon name="plus" color={theme.color.text.secondary} />
        }
      />
      <TextField
        value={text}
        onChangeText={onChangeText}
        placeholder="问问管家…"
        multiline
        editable={!sending}
        onContentSizeChange={(event) => {
          if (text === '') {
            setInputHeight(minHeight);
            return;
          }
          // contentSize.height includes the vertical padding, so it can
          // drive the box height directly (clamped to the composer range).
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
            name="x"
            size={20}
            color={theme.color.danger.onDanger}
          />
        </AnimatedPressable>
      ) : (
        <AnimatedPressable
          accessibilityRole="button"
          accessibilityLabel="发送"
          accessibilityState={{ disabled: !canSend }}
          disabled={!canSend}
          onPress={onSend}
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
  );
}
