import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

import {
  INITIAL_FADE_RISE_ENTRANCE_STATE,
  beginFadeRiseEntrance,
  fadeRiseUsesHardwareTexture,
  finishFadeRiseEntrance,
  type FadeRiseEntranceState,
} from './fade-rise';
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
  // Entrance/played + texture state machine lives in fade-rise.ts
  // (pure, unit-tested). The texture is on exactly while the
  // entrance runs, so descendant elevation shadows stay soft
  // instead of solidifying into grey rects during the fade
  // (docs/2027-01-01-android-elevation-shadow.md).
  const entranceRef = useRef<FadeRiseEntranceState>(
    INITIAL_FADE_RISE_ENTRANCE_STATE,
  );
  const [animating, setAnimating] = useState(false);

  // Runs on the JS thread via runOnJS below: the pure fade-rise
  // helpers are remote functions as far as the UI runtime is
  // concerned and must never be called synchronously from the
  // withTiming callback (Worklets throws on that).
  const finishEntrance = useCallback(() => {
    const done = finishFadeRiseEntrance(entranceRef.current);
    entranceRef.current = done;
    setAnimating(fadeRiseUsesHardwareTexture(done));
  }, []);

  useEffect(() => {
    const next = beginFadeRiseEntrance(entranceRef.current, active);
    if (next === entranceRef.current) return;
    entranceRef.current = next;
    setAnimating(fadeRiseUsesHardwareTexture(next));
    progress.value = 0;
    progress.value = withDelay(
      reduceMotion ? 0 : index * 40,
      withTiming(
        1,
        {
          duration: reduceMotion
            ? theme.motion.duration.quick
            : theme.motion.duration.base,
          easing: Easing.bezier(...theme.motion.easing.out),
        },
        (finished) => {
          if (finished) {
            runOnJS(finishEntrance)();
          }
        },
      ),
    );
  }, [active, finishEntrance, index, progress, reduceMotion, theme]);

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
    <Animated.View
      style={[style, animatedStyle]}
      renderToHardwareTextureAndroid={animating}
    >
      {children}
    </Animated.View>
  );
}
