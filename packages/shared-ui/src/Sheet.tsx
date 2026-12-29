import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { Button } from './Button';
import { useSafeInsets } from './Screen';
import { useTheme } from './theme';

export interface SheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  /** Close button label shown in the header when a title is given. */
  closeLabel?: string;
  children: ReactNode;
}

/** Distance (px) past which releasing the drag dismisses the sheet. */
const DISMISS_DISTANCE = 120;
/** Downward fling velocity (px/s) past which releasing dismisses. */
const DISMISS_VELOCITY = 500;

/**
 * Bottom-sheet shell: scrim tap-to-close, drag handle, sheet radius/surface.
 * Dragging the handle down past the threshold dismisses (spring-back otherwise).
 * Callers own scrolling content.
 */
export function Sheet({
  visible,
  onClose,
  title,
  closeLabel = '关闭',
  children,
}: SheetProps) {
  const theme = useTheme();
  // Bottom sheets anchor to the screen edge, outside any Screen, so
  // they must clear the home indicator / gesture bar themselves.
  const insets = useSafeInsets();
  const translateY = useSharedValue(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (visible) {
      // Assignment cancels any in-flight animation and snaps back.
      translateY.value = 0;
    }
  }, [visible, translateY]);

  const finishDragClose = useCallback(() => {
    onCloseRef.current();
    translateY.value = 0;
  }, [translateY]);

  // Handle drag: the sheet follows the finger on the UI thread;
  // releasing past the distance/fling threshold dismisses through the
  // same exit, otherwise springs back (mirrors the old PanResponder).
  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .onBegin(() => {
          cancelAnimation(translateY);
        })
        .onUpdate((event) => {
          translateY.value = Math.max(event.translationY, 0);
        })
        .onEnd((event) => {
          if (
            event.translationY > DISMISS_DISTANCE ||
            (event.translationY > 24 && event.velocityY > DISMISS_VELOCITY)
          ) {
            translateY.value = withTiming(
              600,
              { duration: theme.motion.duration.quick },
              (finished) => {
                if (finished) {
                  runOnJS(finishDragClose)();
                }
              },
            );
          } else {
            translateY.value = withSpring(0, { damping: 20, stiffness: 200 });
          }
        }),
    [theme, translateY, finishDragClose],
  );

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: { flex: 1, justifyContent: 'flex-end' },
        scrim: {
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: theme.color.text.primary,
          opacity: 0.35,
        },
        sheet: {
          maxHeight: '88%',
          backgroundColor: theme.color.surface.sheet,
          borderTopLeftRadius: theme.radius.sheet,
          borderTopRightRadius: theme.radius.sheet,
          paddingTop: theme.spacing.lg,
          paddingBottom: theme.spacing.lg + insets.bottom,
          paddingLeft: theme.spacing.lg + insets.left,
          paddingRight: theme.spacing.lg + insets.right,
          ...theme.elevation.floatingRaised,
        },
        handleArea: {
          alignItems: 'center',
          paddingVertical: theme.spacing.sm,
          marginBottom: theme.spacing.sm,
        },
        handle: {
          width: 40,
          height: theme.spacing.xs,
          borderRadius: theme.radius.pill,
          backgroundColor: theme.color.border.strong,
        },
        header: {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: theme.spacing.md,
        },
        title: { ...theme.typography.title, flex: 1 },
      }),
    [theme, insets],
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.container}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="关闭"
          onPress={onClose}
          style={styles.scrim}
        />
        <Animated.View style={[styles.sheet, animatedStyle]}>
          <GestureDetector gesture={panGesture}>
            <View style={styles.handleArea}>
              <View style={styles.handle} />
            </View>
          </GestureDetector>
          {title ? (
            <View style={styles.header}>
              <Text style={styles.title} numberOfLines={1}>
                {title}
              </Text>
              <Button
                title={closeLabel}
                variant="ghost"
                accessibilityLabel="关闭"
                onPress={onClose}
              />
            </View>
          ) : null}
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}
