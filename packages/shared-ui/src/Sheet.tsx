import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import {
  Animated,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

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
/** Downward fling velocity (px/ms) past which releasing dismisses. */
const DISMISS_VELOCITY = 0.5;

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
  const translateY = useRef(new Animated.Value(0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (visible) {
      translateY.setValue(0);
    }
  }, [visible, translateY]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderMove: (_event, gesture) => {
          if (gesture.dy > 0) {
            translateY.setValue(gesture.dy);
          }
        },
        onPanResponderRelease: (_event, gesture) => {
          if (
            gesture.dy > DISMISS_DISTANCE ||
            (gesture.dy > 24 && gesture.vy > DISMISS_VELOCITY)
          ) {
            Animated.timing(translateY, {
              toValue: 600,
              duration: theme.motion.duration.quick,
              useNativeDriver: true,
            }).start(() => {
              onCloseRef.current();
              translateY.setValue(0);
            });
          } else {
            Animated.spring(translateY, {
              toValue: 0,
              useNativeDriver: true,
              speed: 20,
              bounciness: 4,
            }).start();
          }
        },
      }),
    [theme, translateY],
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
        <Animated.View
          style={[styles.sheet, { transform: [{ translateY }] }]}
        >
          <View style={styles.handleArea} {...panResponder.panHandlers}>
            <View style={styles.handle} />
          </View>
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
