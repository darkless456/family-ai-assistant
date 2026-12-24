import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  AppIcon,
  Button,
  IconButton,
  TextField,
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
  const styles = useMemo(
    () =>
      StyleSheet.create({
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
        input: {
          flex: 1,
          // Override TextField's 72pt multiline minHeight so a one-line
          // composer aligns with the 44pt attach/send buttons; it still
          // grows with content up to maxHeight.
          minHeight: theme.control.minTouchTarget,
          maxHeight: 120,
          borderRadius: theme.radius.panel,
        },
      }),
    [theme],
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
        style={styles.input}
      />
      {sending ? (
        <Button title="停止" variant="danger" accessibilityLabel="停止生成" onPress={onStop} />
      ) : (
        <Button title="发送" disabled={!canSend} accessibilityLabel="发送" onPress={onSend} />
      )}
    </View>
  );
}
