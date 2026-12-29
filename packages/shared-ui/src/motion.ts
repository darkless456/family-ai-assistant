import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, Pressable } from 'react-native';
import {
  cancelAnimation,
  createAnimatedComponent,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
  type AnimatedStyle,
} from 'react-native-reanimated';

import { useTheme } from './theme';

/** Pressable whose style can carry reanimated values (press scale). */
export const AnimatedPressable = createAnimatedComponent(Pressable);

/** Live reduced-motion preference; transitions degrade to opacity only. */
export function useReduceMotion(): boolean {
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (!cancelled) setReduceMotion(enabled);
      })
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      setReduceMotion,
    );
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, []);

  return reduceMotion;
}

export interface PressScale {
  /** Raw shared scale (compose further with useAnimatedStyle). */
  scale: SharedValue<number>;
  /** Animated style carrying `transform: [{ scale }]`. */
  pressStyle: AnimatedStyle<Record<string, unknown>>;
  reduceMotion: boolean;
  /**
   * Live pressed state for static style arrays. NOTE: reanimated's
   * AnimatedPressable does not apply Pressable's style-as-function
   * prop (it silently drops the whole style) — consumers must use a
   * static style array keyed off this flag instead of the callback.
   */
  pressed: boolean;
  onPressIn: () => void;
  onPressOut: () => void;
}

/**
 * Press feedback shared by controls: scale toward the theme's
 * `pressScale` token on press-in (motion.press duration), settle back
 * on press-out. Disabled controls and reduced-motion stay at 1. Apply
 * `pressStyle` into an `AnimatedPressable` style (or compose `scale`).
 */
export function usePressScale(disabled = false): PressScale {
  const theme = useTheme();
  const reduceMotion = useReduceMotion();
  const scale = useSharedValue(1);

  const animateTo = useCallback(
    (toValue: number) => {
      if (disabled || reduceMotion) {
        cancelAnimation(scale);
        scale.value = 1;
        return;
      }
      scale.value = withTiming(toValue, {
        duration: theme.motion.duration.press,
        easing: Easing.bezier(...theme.motion.easing.out),
      });
    },
    [disabled, reduceMotion, scale, theme],
  );

  const [pressed, setPressed] = useState(false);
  const onPressIn = useCallback(() => {
    setPressed(true);
    animateTo(theme.motion.pressScale);
  }, [animateTo, theme]);
  const onPressOut = useCallback(() => {
    setPressed(false);
    animateTo(1);
  }, [animateTo]);

  const pressStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return { scale, pressStyle, pressed, reduceMotion, onPressIn, onPressOut };
}
