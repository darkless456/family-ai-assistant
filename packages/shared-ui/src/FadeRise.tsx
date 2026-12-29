import { useEffect, useRef, type ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

import { useReduceMotion } from './motion';
import { useTheme } from './theme';

export interface FadeRiseProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Stagger slot: start delay is index * 40ms. */
  index?: number;
  /**
   * Play once, when this first becomes true (e.g. the first time its
   * host tab is shown); later activations do not replay. Defaults true.
   */
  active?: boolean;
}

/**
 * One-shot entrance: fade in while rising by the theme's `rise` token
 * over motion.base, sequenced by `index`. For content that stays
 * mounted afterwards (keep-alive tab pages), so the entrance plays on
 * first display only. Reduced motion degrades to a quick fade.
 */
export function FadeRise({
  children,
  style,
  index = 0,
  active = true,
}: FadeRiseProps) {
  const theme = useTheme();
  const reduceMotion = useReduceMotion();
  const progress = useSharedValue(0);
  const playedRef = useRef(false);

  useEffect(() => {
    if (!active || playedRef.current) return;
    playedRef.current = true;
    progress.value = 0;
    progress.value = withDelay(
      reduceMotion ? 0 : index * 40,
      withTiming(1, {
        duration: reduceMotion
          ? theme.motion.duration.quick
          : theme.motion.duration.base,
        easing: Easing.bezier(...theme.motion.easing.out),
      }),
    );
  }, [active, index, progress, reduceMotion, theme]);

  const animatedStyle = useAnimatedStyle(
    () => ({
      opacity: progress.value,
      transform: [
        {
          translateY: reduceMotion
            ? 0
            : interpolate(progress.value, [0, 1], [theme.motion.rise, 0]),
        },
      ],
    }),
    [reduceMotion, theme, progress],
  );

  return (
    <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>
  );
}
