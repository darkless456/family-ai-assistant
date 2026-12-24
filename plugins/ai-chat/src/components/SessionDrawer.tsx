import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useTheme } from '@family-ai/shared-ui';

import { formatSessionListTime, shortModelName } from '../domain';
import type { ChatSession } from '../types';

export interface SessionDrawerProps {
  visible: boolean;
  sessions: readonly ChatSession[];
  activeSessionId: string | null;
  sending: boolean;
  onClose: () => void;
  onSelect: (sessionId: string) => void;
  onNew: () => void;
  onDelete: (sessionId: string) => void;
  onOpenSettings: () => void;
}

/** Session list drawer with new/delete/settings entries (design §4). */
export function SessionDrawer({
  visible,
  sessions,
  activeSessionId,
  sending,
  onClose,
  onSelect,
  onNew,
  onDelete,
  onOpenSettings,
}: SessionDrawerProps) {
  const theme = useTheme();
  const styles = StyleSheet.create({
    backdrop: {
      flex: 1,
      flexDirection: 'row',
      backgroundColor: theme.color.text.tertiary,
    },
    panel: {
      width: '85%',
      maxWidth: 340,
      backgroundColor: theme.color.surface.sheet,
      padding: theme.spacing.md,
    },
    panelScrim: {
      flex: 1,
    },
    title: {
      ...theme.typography.heading,
      marginBottom: theme.spacing.md,
    },
    actionRow: {
      paddingVertical: theme.spacing.sm,
    },
    newText: {
      ...theme.typography.body,
      color: theme.color.accent.ink,
    },
    settingsText: {
      ...theme.typography.body,
      color: theme.color.text.primary,
    },
    divider: {
      height: 1,
      backgroundColor: theme.color.border.subtle,
      marginVertical: theme.spacing.sm,
    },
    sessionRow: {
      paddingVertical: theme.spacing.sm,
      paddingHorizontal: theme.spacing.sm,
      borderRadius: theme.radius.panel,
    },
    sessionRowActive: {
      backgroundColor: theme.color.accent.wash,
    },
    sessionMainRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.sm,
    },
    sessionTitle: {
      ...theme.typography.body,
      flex: 1,
    },
    sessionMeta: {
      ...theme.typography.caption,
      marginTop: theme.spacing.xs,
    },
    deleteText: {
      ...theme.typography.group,
      color: theme.color.danger.primary,
    },
    emptyText: {
      ...theme.typography.caption,
      paddingVertical: theme.spacing.md,
    },
  });

  const confirmDelete = (session: ChatSession): void => {
    Alert.alert('删除会话', `确定删除「${session.title}」吗？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: () => onDelete(session.id),
      },
    ]);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.panel}>
          <Text style={styles.title}>会话</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              onNew();
              onClose();
            }}
            style={styles.actionRow}
          >
            <Text style={styles.newText}>＋ 新建会话</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              onClose();
              onOpenSettings();
            }}
            style={styles.actionRow}
          >
            <Text style={styles.settingsText}>设置</Text>
          </Pressable>
          <View style={styles.divider} />
          <ScrollView>
            {sessions.length === 0 ? (
              <Text style={styles.emptyText}>还没有会话，发送第一条消息开始。</Text>
            ) : (
              sessions.map((session) => {
                const active = session.id === activeSessionId;
                const busy = sending && active;
                return (
                  <Pressable
                    key={session.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active, disabled: busy }}
                    disabled={busy}
                    onPress={() => {
                      onSelect(session.id);
                      onClose();
                    }}
                    style={[
                      styles.sessionRow,
                      active && styles.sessionRowActive,
                    ]}
                  >
                    <View style={styles.sessionMainRow}>
                      <Text style={styles.sessionTitle} numberOfLines={1}>
                        {session.title}
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`删除会话 ${session.title}`}
                        disabled={busy}
                        onPress={() => confirmDelete(session)}
                        hitSlop={theme.spacing.sm}
                      >
                        <Text style={styles.deleteText}>删除</Text>
                      </Pressable>
                    </View>
                    <Text style={styles.sessionMeta}>
                      {formatSessionListTime(session.updatedAt)} ·{' '}
                      {shortModelName(session.modelId)}
                    </Text>
                  </Pressable>
                );
              })
            )}
          </ScrollView>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="关闭会话列表"
          onPress={onClose}
          style={styles.panelScrim}
        />
      </View>
    </Modal>
  );
}
