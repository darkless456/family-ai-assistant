import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import {
  AnimatedPressable,
  AppIcon,
  Button,
  EmptyState,
  IconButton,
  IconWell,
  ListRow,
  useSafeInsets,
  useTheme,
} from '@family-ai/shared-ui';

import { formatSessionListTime, shortModelName } from '../domain';
import type { ChatSession } from '../types';

/** Panel width: 85% of the window, capped (mirrors the panel style). */
const PANEL_WIDTH_FRACTION = 0.85;
const PANEL_MAX_WIDTH = 340;

export interface SessionDrawerProps {
  visible: boolean;
  sessions: readonly ChatSession[];
  activeSessionId: string | null;
  sending: boolean;
  onClose: () => void;
  onSelect: (sessionId: string) => void;
  onNew: () => void;
  onDelete: (sessionId: string) => void;
}

/**
 * Session list drawer with new/delete entries (design §4). Global
 * model settings are not linked from here: they live on the host AI
 * gateway entries (family dashboard + My tab) to avoid a duplicate
 * copy inside the chat page; the header picker covers per-session
 * model choice.
 *
 * Layout mirrors the chat page itself: a raised `page` panel (one
 * level above the canvas chat ground behind the scrim) with grey
 * `ListRow` cells, sheet-radius rounded edge with floating elevation,
 * a primary "新建会话" action (same filled accent as the composer's
 * 发送), and the voice-wash empty state from the chat landing. As a
 * Modal it renders outside `Screen`, so it clears the system bars via
 * `useSafeInsets` instead of sliding under the status bar.
 *
 * Every row carries the same leading message tile so titles stay
 * aligned; the active session is marked by the selected wash plus a
 * filled accent tile, not a lone leading check (which indented only
 * that row and duplicated the wash). This is a navigation list, not
 * a picker — the trailing-check convention lives in ModelPickerSheet.
 */
export function SessionDrawer({
  visible,
  sessions,
  activeSessionId,
  sending,
  onClose,
  onSelect,
  onNew,
  onDelete,
}: SessionDrawerProps) {
  const theme = useTheme();
  const insets = useSafeInsets();
  const { width: windowWidth } = useWindowDimensions();
  // Numeric panel width (85% capped): the GestureDetector wrapper
  // makes a percentage width resolve against an indefinite parent.
  const panelWidth = Math.min(
    windowWidth * PANEL_WIDTH_FRACTION,
    PANEL_MAX_WIDTH,
  );
  const styles = StyleSheet.create({
    backdrop: {
      flex: 1,
      flexDirection: 'row',
    },
    panel: {
      width: panelWidth,
      backgroundColor: theme.color.page,
      borderTopRightRadius: theme.radius.sheet,
      borderBottomRightRadius: theme.radius.sheet,
      borderRightWidth: 1,
      borderRightColor: theme.color.border.subtle,
      paddingTop: insets.top + theme.spacing.sm,
      paddingBottom: insets.bottom + theme.spacing.sm,
      paddingLeft: theme.spacing.lg + insets.left,
      paddingRight: theme.spacing.lg,
      ...theme.elevation.floatingRaised,
    },
    panelScrim: {
      flex: 1,
      // Opacity comes from the animated scrim style (fades with the
      // panel), not a static value.
      backgroundColor: theme.color.text.primary,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.sm,
      marginBottom: theme.spacing.md,
    },
    title: {
      ...theme.typography.title,
      flex: 1,
    },
    listHeading: {
      ...theme.typography.group,
      paddingHorizontal: theme.spacing.xs,
      marginTop: theme.spacing.lg,
      marginBottom: theme.spacing.sm,
    },
    sessionScroll: { flex: 1 },
    sessionList: {
      gap: theme.spacing.xs,
      paddingBottom: theme.spacing.sm,
    },
    deleteButton: {
      width: theme.control.minTouchTarget,
      height: theme.control.minTouchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });

  // Horizontal slide-in/out on a shared progress value (the Modal
  // itself never animates now: `animationType="none"` plus our own
  // exit keeps the native hardware-back consumption of a visible
  // Modal while the panel exits sideways before unmounting).
  const progress = useSharedValue(0);
  const dragBase = useSharedValue(1);
  const [mounted, setMounted] = useState(false);
  const mountedRef = useRef(false);
  const finishExit = useCallback((value: boolean) => {
    mountedRef.current = value;
    setMounted(value);
  }, []);

  useEffect(() => {
    if (visible) {
      mountedRef.current = true;
      setMounted(true);
      cancelAnimation(progress);
      progress.value = 0;
      progress.value = withTiming(1, {
        duration: theme.motion.duration.page,
        easing: Easing.bezier(...theme.motion.easing.standard),
      });
    } else if (mountedRef.current) {
      progress.value = withTiming(
        0,
        {
          duration: theme.motion.duration.quick,
          easing: Easing.bezier(...theme.motion.easing.in),
        },
        (finished) => {
          if (finished) {
            runOnJS(finishExit)(false);
          }
        },
      );
    }
  }, [visible, progress, theme, finishExit]);

  const panelAnimatedStyle = useAnimatedStyle(
    () => ({
      transform: [
        {
          translateX: interpolate(
            progress.value,
            [0, 1],
            [-panelWidth, 0],
          ),
        },
      ],
    }),
    [panelWidth, progress],
  );
  const scrimAnimatedStyle = useAnimatedStyle(
    () => ({
      opacity: interpolate(progress.value, [0, 1], [0, 0.35]),
    }),
    [progress],
  );

  // Leftward drag on the panel follows the finger; releasing past
  // the fraction/fling threshold closes (through the parent's
  // visible flag, so the exit animation above plays), else springs
  // back. Vertical list scrolls fail this gesture via failOffsetY.
  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX(-12)
        .failOffsetY([-14, 14])
        .onBegin(() => {
          cancelAnimation(progress);
          dragBase.value = progress.value;
        })
        .onUpdate((event) => {
          const next =
            dragBase.value + event.translationX / Math.max(panelWidth, 1);
          progress.value = Math.min(1, Math.max(0, next));
        })
        .onEnd((event) => {
          if (
            event.translationX < -panelWidth * 0.35 ||
            (event.translationX < -24 && event.velocityX < -500)
          ) {
            runOnJS(onClose)();
          } else {
            progress.value = withSpring(1, { damping: 22, stiffness: 200 });
          }
        }),
    [onClose, panelWidth, progress, dragBase],
  );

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
      visible={mounted}
      transparent
      animationType="none"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <GestureDetector gesture={panGesture}>
        <Animated.View style={[styles.panel, panelAnimatedStyle]}>
          <View style={styles.header}>
            <Text style={styles.title}>会话</Text>
            <IconButton
              accessibilityLabel="关闭会话列表"
              onPress={onClose}
              icon={<AppIcon name="x" />}
            />
          </View>
          <Button
            title="新建会话"
            accessibilityLabel="新建会话"
            onPress={() => {
              onNew();
              onClose();
            }}
          />
          {sessions.length === 0 ? (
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
              title="还没有会话"
              message="发送第一条消息后，会话会出现在这里。"
            />
          ) : (
            <>
              <Text style={styles.listHeading}>最近会话</Text>
              <ScrollView
                style={styles.sessionScroll}
                contentContainerStyle={styles.sessionList}
              >
                {sessions.map((session) => {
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
                      leading={
                        <IconWell
                          backgroundColor={
                            active
                              ? theme.color.accent.primary
                              : theme.color.surface.inset
                          }
                        >
                          <AppIcon
                            name="message-circle"
                            size={20}
                            color={
                              active
                                ? theme.color.accent.onAccent
                                : theme.color.text.secondary
                            }
                          />
                        </IconWell>
                      }
                      trailing={
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`删除会话 ${session.title}`}
                          disabled={busy}
                          style={styles.deleteButton}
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
                })}
              </ScrollView>
            </>
          )}
        </Animated.View>
        </GestureDetector>
        <AnimatedPressable
          accessibilityRole="button"
          accessibilityLabel="关闭会话列表"
          onPress={onClose}
          style={[styles.panelScrim, scrimAnimatedStyle]}
        />
      </View>
    </Modal>
  );
}
