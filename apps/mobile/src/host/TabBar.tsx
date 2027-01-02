import { useEffect, useMemo, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import {
  AnimatedPressable,
  AppIcon,
  usePressScale,
  useSafeInsets,
  useTheme,
  type AppIconName,
} from '@family-ai/shared-ui';

export type HostTabId = 'family' | 'chat' | 'me';

export interface TabBarProps {
  activeTab: HostTabId;
  onChange: (tab: HostTabId) => void;
  /** Red dot on the 我的 tab while an optional update is pending. */
  showMeBadge?: boolean;
}

const CENTER_SIZE = 48;
const CENTER_FRAME_WIDTH = 68;
/** Center circle's middle sits this far below the pill's top edge. */
const CENTER_CENTER_OFFSET = 2;

/**
 * Layout metrics the host shell needs to reserve space for this
 * overlay bar at the bottom of tab pages: the pill height (side
 * content 44 + pill vertical padding) and how far the center circle
 * protrudes above the pill.
 */
export const TAB_BAR_PILL_HEIGHT = 52;
export const TAB_BAR_CENTER_PROTRUSION = CENTER_SIZE / 2 - CENTER_CENTER_OFFSET;

interface SideTabProps {
  label: string;
  icon: AppIconName;
  selected: boolean;
  onPress: () => void;
  /** Small dot at the icon's top-right (e.g. update available on 我的). */
  showBadge?: boolean;
}

/**
 * Side pill tab: press-scale feedback plus a small spring pop when it
 * becomes selected (the icon's color token swap stays instant — the
 * pop carries the selection change). Owns its hooks, unlike the
 * former inline render helper.
 */
function SideTab({ label, icon, selected, onPress, showBadge = false }: SideTabProps) {
  const theme = useTheme();
  const { scale, pressed, reduceMotion, onPressIn, onPressOut } =
    usePressScale(false);
  const pop = useSharedValue(1);
  const wasSelected = useRef(selected);

  useEffect(() => {
    if (selected && !wasSelected.current && !reduceMotion) {
      pop.value = 0.8;
      pop.value = withTiming(1, {
        duration: theme.motion.duration.base,
        easing: Easing.bezier(...theme.motion.easing.spring),
      });
    }
    wasSelected.current = selected;
  }, [selected, reduceMotion, theme, pop]);

  // Press scale and selection pop compose into one transform.
  const animatedStyle = useAnimatedStyle(
    () => ({ transform: [{ scale: scale.value * pop.value }] }),
    [scale, pop],
  );

  const styles = useMemo(
    () =>
      StyleSheet.create({
        sideSlot: {
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
        },
        sideTab: {
          minHeight: theme.control.minTouchTarget,
          alignItems: 'center',
          justifyContent: 'center',
          gap: theme.spacing.xs,
          paddingHorizontal: theme.spacing.sm,
          borderRadius: theme.radius.pill,
        },
        sideTabPressed: {
          backgroundColor: theme.color.surface.pressed,
        },
        sideLabel: {
          ...theme.typography.caption,
        },
        sideLabelSelected: {
          ...theme.typography.caption,
          color: theme.color.accent.ink,
          fontWeight: '600',
        },
        iconWrap: {
          position: 'relative',
        },
        badge: {
          position: 'absolute',
          top: -2,
          right: -5,
          width: 9,
          height: 9,
          borderRadius: theme.radius.pill,
          backgroundColor: theme.color.danger.primary,
          borderWidth: 1.5,
          borderColor: theme.color.surface.primary,
        },
      }),
    [theme],
  );

  return (
    <View style={styles.sideSlot}>
      <AnimatedPressable
        accessibilityRole="button"
        accessibilityLabel={showBadge ? `${label}，有新版本` : label}
        accessibilityState={{ selected }}
        onPress={onPress}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        android_ripple={{
          color: theme.color.surface.pressed,
          borderless: false,
        }}
        style={[
          styles.sideTab,
          pressed ? styles.sideTabPressed : null,
          animatedStyle,
        ]}
      >
        <View style={styles.iconWrap}>
          <AppIcon
            name={icon}
            size={22}
            color={selected ? theme.color.accent.ink : theme.color.text.secondary}
          />
          {showBadge ? <View style={styles.badge} /> : null}
        </View>
        <Text style={selected ? styles.sideLabelSelected : styles.sideLabel}>
          {label}
        </Text>
      </AnimatedPressable>
    </View>
  );
}

/**
 * Host bottom tab bar as a floating pill (same white capsule recipe
 * as the chat composer: surface.primary + hairline + floating
 * elevation) hovering over each page's ground, so it follows the
 * gradient/canvas instead of cutting it with a full-width band.
 * The raised center entry straddles the pill's top edge via absolute
 * positioning, keeping the pill at side-tab height. The wrapper owns
 * the bottom safe-area inset; its transparent margins let the page
 * ground show through around and below the pill.
 */
export function TabBar({ activeTab, onChange, showMeBadge = false }: TabBarProps) {
  const theme = useTheme();
  const insets = useSafeInsets();
  const {
    pressStyle: centerPressStyle,
    onPressIn: centerPressIn,
    onPressOut: centerPressOut,
  } = usePressScale(false);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        wrapper: {
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          paddingHorizontal: theme.spacing.md,
          paddingBottom: insets.bottom + theme.spacing.xs,
          backgroundColor: 'transparent',
        },
        pill: {
          flexDirection: 'row',
          alignItems: 'stretch',
          paddingHorizontal: theme.spacing.sm,
          paddingVertical: theme.spacing.xs,
          borderRadius: theme.radius.pill,
          borderWidth: 1,
          borderColor: theme.color.border.subtle,
          backgroundColor: theme.color.surface.primary,
          ...theme.elevation.floating,
        },
        centerSlot: {
          flex: 1,
          alignItems: 'center',
        },
        centerPressable: {
          position: 'absolute',
          left: '50%',
          marginLeft: -CENTER_FRAME_WIDTH / 2,
          // Circle center lands CENTER_CENTER_OFFSET below the pill's
          // top edge (pill paddingTop puts the slot origin inside).
          top:
            -theme.spacing.xs -
            CENTER_SIZE / 2 +
            CENTER_CENTER_OFFSET,
          width: CENTER_FRAME_WIDTH,
          alignItems: 'center',
          gap: theme.spacing.xs,
        },
        centerButton: {
          width: CENTER_SIZE,
          height: CENTER_SIZE,
          borderRadius: theme.radius.pill,
          borderWidth: 2,
          borderColor: theme.color.surface.primary,
          alignItems: 'center',
          justifyContent: 'center',
        },
        centerButtonIdle: {
          backgroundColor: theme.color.voice.wash,
          ...theme.elevation.floating,
        },
        centerButtonActive: {
          backgroundColor: theme.color.voice.primary,
          ...theme.elevation.floatingRaised,
        },
        centerLabel: {
          ...theme.typography.caption,
        },
        centerLabelSelected: {
          ...theme.typography.caption,
          color: theme.color.voice.primary,
          fontWeight: '600',
        },
      }),
    [theme, insets],
  );

  const chatSelected = activeTab === 'chat';

  return (
    // Overlay on top of the tab pages: transparent margins pass
    // touches through to the page beneath (box-none).
    <View style={styles.wrapper} pointerEvents="box-none">
      <View style={styles.pill}>
        <SideTab
          label="家庭"
          icon="house"
          selected={activeTab === 'family'}
          onPress={() => onChange('family')}
        />
        <View style={styles.centerSlot}>
          <AnimatedPressable
            accessibilityRole="button"
            accessibilityLabel="管家，AI 聊天"
            accessibilityState={{ selected: chatSelected }}
            onPress={() => onChange('chat')}
            onPressIn={centerPressIn}
            onPressOut={centerPressOut}
            android_ripple={{
              color: theme.color.surface.pressed,
              borderless: false,
            }}
            style={[styles.centerPressable, centerPressStyle]}
          >
            <View
              style={[
                styles.centerButton,
                chatSelected ? styles.centerButtonActive : styles.centerButtonIdle,
              ]}
            >
              <AppIcon
                name="message-circle"
                size={24}
                color={
                  chatSelected
                    ? theme.color.voice.onVoice
                    : theme.color.voice.primary
                }
              />
            </View>
            <Text
              style={chatSelected ? styles.centerLabelSelected : styles.centerLabel}
            >
              管家
            </Text>
          </AnimatedPressable>
        </View>
        <SideTab
          label="我的"
          icon="circle-user-round"
          selected={activeTab === 'me'}
          onPress={() => onChange('me')}
          showBadge={showMeBadge}
        />
      </View>
    </View>
  );
}
