import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  AppIcon,
  IconWell,
  ListRow,
  useTheme,
} from '@family-ai/shared-ui';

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
    },
    panel: {
      width: '85%',
      maxWidth: 340,
      backgroundColor: theme.color.surface.sheet,
      padding: theme.spacing.md,
    },
    panelScrim: {
      flex: 1,
      backgroundColor: theme.color.text.primary,
      opacity: 0.35,
    },
    title: {
      ...theme.typography.heading,
      marginBottom: theme.spacing.md,
    },
    divider: {
      height: 1,
      backgroundColor: theme.color.border.subtle,
      marginVertical: theme.spacing.sm,
    },
    sessionList: {
      gap: theme.spacing.xs,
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
          <ListRow
            title="新建会话"
            hideChevron
            leading={
              <IconWell backgroundColor={theme.color.accent.wash} size={32}>
                <AppIcon
                  name="plus"
                  size={18}
                  color={theme.color.accent.ink}
                />
              </IconWell>
            }
            onPress={() => {
              onNew();
              onClose();
            }}
          />
          <ListRow
            title="设置"
            hideChevron
            leading={
              <IconWell backgroundColor={theme.color.surface.inset} size={32}>
                <AppIcon name="settings" size={18} />
              </IconWell>
            }
            onPress={() => {
              onClose();
              onOpenSettings();
            }}
            style={{ marginTop: theme.spacing.xs }}
          />
          <View style={styles.divider} />
          <ScrollView contentContainerStyle={styles.sessionList}>
            {sessions.length === 0 ? (
              <Text style={styles.emptyText}>还没有会话，发送第一条消息开始。</Text>
            ) : (
              sessions.map((session) => {
                const active = session.id === activeSessionId;
                const busy = sending && active;
                return (
                  <ListRow
                    key={session.id}
                    title={session.title}
                    subtitle={`${formatSessionListTime(session.updatedAt)} · ${shortModelName(session.modelId)}`}
                    accessibilityLabel={`打开会话 ${session.title}`}
                    selected={active}
                    disabled={busy}
                    hideChevron
                    trailing={
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`删除会话 ${session.title}`}
                        disabled={busy}
                        hitSlop={theme.spacing.sm}
                        onPress={() => confirmDelete(session)}
                      >
                        <AppIcon
                          name="trash-2"
                          size={18}
                          color={theme.color.danger.primary}
                        />
                      </Pressable>
                    }
                    onPress={() => {
                      onSelect(session.id);
                      onClose();
                    }}
                  />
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
