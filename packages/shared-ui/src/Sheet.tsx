import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  Modal,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { Button } from './Button';
import { AnimatedPressable } from './motion';
import { useSafeInsets } from './Screen';
import { resolveSheetHeight } from './sheet-transition';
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
 *
 * Entrance/exit are drawn here (the Modal itself never animates) so
 * the durations are predictable on every Android version instead of
 * depending on the native Modal slide, whose exit finished almost
 * instantly on device. One shared translateY drives entrance,
 * drag-to-dismiss and exit; the scrim opacity follows it.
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
  const { height: windowHeight } = useWindowDimensions();
  const translateY = useSharedValue(0);
  const dragBase = useSharedValue(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Delayed unmount: the exit animation runs while still mounted,
  // then the Modal unmounts (mirrors SessionDrawer).
  const [mounted, setMounted] = useState(false);
  const mountedRef = useRef(false);
  // Travel distance for slide-in/out: the measured sheet height once
  // laid out, the window height before that (fully off-screen).
  const [sheetHeight, setSheetHeight] = useState(windowHeight);
  const sheetHeightRef = useRef(windowHeight);

  const finishExit = useCallback(() => {
    mountedRef.current = false;
    setMounted(false);
  }, []);

  const finishDragClose = useCallback(() => {
    onCloseRef.current();
    mountedRef.current = false;
    setMounted(false);
  }, []);

  useEffect(() => {
    if (visible) {
      mountedRef.current = true;
      setMounted(true);
      cancelAnimation(translateY);
      translateY.value = resolveSheetHeight(
        sheetHeightRef.current,
        windowHeight,
      );
      translateY.value = withTiming(0, {
        duration: theme.motion.duration.sheet,
        easing: Easing.bezier(...theme.motion.easing.standard),
      });
    } else if (mountedRef.current) {
      translateY.value = withTiming(
        resolveSheetHeight(sheetHeightRef.current, windowHeight),
        {
          duration: theme.motion.duration.quick,
          easing: Easing.bezier(...theme.motion.easing.in),
        },
        (finished) => {
          if (finished) {
            runOnJS(finishExit)();
          }
        },
      );
    }
  }, [visible, theme, translateY, windowHeight, finishExit]);

  const handleSheetLayout = useCallback((event: LayoutChangeEvent) => {
    const height = event.nativeEvent.layout.height;
    if (height > 0) {
      sheetHeightRef.current = height;
      setSheetHeight(height);
    }
  }, []);

  // Handle drag: the sheet follows the finger on the UI thread;
  // releasing past the distance/fling threshold dismisses through the
  // same exit, otherwise springs back (mirrors the old PanResponder).
  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .onBegin(() => {
          cancelAnimation(translateY);
          dragBase.value = translateY.value;
        })
        .onUpdate((event) => {
          translateY.value = Math.max(
            0,
            dragBase.value + event.translationY,
          );
        })
        .onEnd((event) => {
          if (
            event.translationY > DISMISS_DISTANCE ||
            (event.translationY > 24 && event.velocityY > DISMISS_VELOCITY)
          ) {
            translateY.value = withTiming(
              resolveSheetHeight(sheetHeightRef.current, windowHeight),
              {
                duration: theme.motion.duration.quick,
                easing: Easing.bezier(...theme.motion.easing.in),
              },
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
    [theme, translateY, dragBase, windowHeight, finishDragClose],
  );

  const animatedStyle = useAnimatedStyle(
    () => ({
      transform: [{ translateY: translateY.value }],
    }),
    [translateY],
  );
  const scrimAnimatedStyle = useAnimatedStyle(
    () => ({
      opacity: interpolate(translateY.value, [0, sheetHeight], [0.35, 0]),
    }),
    [translateY, sheetHeight],
  );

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
          // Opacity comes from the animated scrim style (follows the sheet).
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
      visible={mounted}
      transparent
      animationType="none"
      onRequestClose={onClose}
    >
      <View style={styles.container}>
        <AnimatedPressable
          accessibilityRole="button"
          accessibilityLabel="关闭"
          onPress={onClose}
          style={[styles.scrim, scrimAnimatedStyle]}
        />
        <Animated.View
          style={[styles.sheet, animatedStyle]}
          onLayout={handleSheetLayout}
        >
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
