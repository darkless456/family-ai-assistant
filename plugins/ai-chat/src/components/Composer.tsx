import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useTheme } from '@family-ai/shared-ui';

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

/** Input row: attachment placeholder + text box + send/stop (design §4). */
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
  const styles = StyleSheet.create({
    container: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: theme.spacing.sm,
      paddingHorizontal: theme.spacing.md,
      paddingVertical: theme.spacing.sm,
      backgroundColor: theme.color.surface.sheet,
      borderTopWidth: 1,
      borderTopColor: theme.color.border.subtle,
    },
    attachButton: {
      minWidth: theme.control.minTouchTarget,
      minHeight: theme.control.minTouchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    attachIcon: {
      ...theme.typography.heading,
      color: theme.color.text.secondary,
    },
    input: {
      flex: 1,
      maxHeight: 120,
      borderRadius: theme.radius.panel,
      borderWidth: 1,
      borderColor: theme.color.border.subtle,
      backgroundColor: theme.color.surface.primary,
      paddingHorizontal: theme.spacing.md,
      paddingVertical: theme.spacing.sm,
      color: theme.color.text.primary,
    },
    sendButton: {
      minWidth: theme.control.minTouchTarget,
      minHeight: theme.control.minTouchTarget,
      borderRadius: theme.radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.color.accent.primary,
      paddingHorizontal: theme.spacing.md,
    },
    sendButtonDisabled: {
      backgroundColor: theme.color.surface.inset,
    },
    sendText: {
      ...theme.typography.group,
      color: theme.color.accent.onAccent,
    },
    sendTextDisabled: {
      color: theme.color.text.tertiary,
    },
  });

  return (
    <View style={styles.container}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="添加附件（即将推出）"
        onPress={onAttach}
        style={styles.attachButton}
      >
        <Text style={styles.attachIcon}>＋</Text>
      </Pressable>
      <TextInput
        value={text}
        onChangeText={onChangeText}
        placeholder="问问管家…"
        placeholderTextColor={theme.color.text.tertiary}
        multiline
        style={[styles.input, { fontSize: theme.typography.body.fontSize }]}
        editable={!sending}
      />
      {sending ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="停止生成"
          onPress={onStop}
          style={styles.sendButton}
        >
          <Text style={styles.sendText}>■ 停止</Text>
        </Pressable>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="发送"
          accessibilityState={{ disabled: !canSend }}
          disabled={!canSend}
          onPress={onSend}
          style={[styles.sendButton, !canSend && styles.sendButtonDisabled]}
        >
          <Text
            style={[styles.sendText, !canSend && styles.sendTextDisabled]}
          >
            发送
          </Text>
        </Pressable>
      )}
    </View>
  );
}
