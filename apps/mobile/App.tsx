import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  BackHandler,
  Keyboard,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing as ReanimatedEasing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { StatusBar } from 'expo-status-bar';
import {
  SafeAreaProvider,
  initialWindowMetrics,
} from 'react-native-safe-area-context';

import {
  AppBar,
  AppIcon,
  IconButton,
  PageGround,
  Screen,
  ThemeProvider,
  useReduceMotion,
  useSafeInsets,
  useTheme,
} from '@family-ai/shared-ui';

import { Gallery } from './src/Gallery';
import { FamilyDashboardScreen } from './src/host/FamilyDashboardScreen';
import { ProfileScreen } from './src/host/ProfileScreen';
import {
  TabBar,
  TAB_BAR_CENTER_PROTRUSION,
  TAB_BAR_PILL_HEIGHT,
  type HostTabId,
} from './src/host/TabBar';
import { getHost, type HostBootstrap } from './src/host/bootstrap';

/** The plugin mounted as the raised center tab (AI chat). */
const CHAT_PLUGIN_ID = 'ai-chat';

type SecondaryPage =
  | { kind: 'plugin'; pluginId: string }
  | { kind: 'pluginSettings'; pluginId: string }
  | { kind: 'gallery' }
  | null;

/** Past this fraction of the width, releasing the edge swipe closes. */
const SWIPE_BACK_CLOSE_FRACTION = 0.35;
/** Rightward fling velocity (px/s) past which releasing closes. */
const SWIPE_BACK_VELOCITY = 500;
/** Leading-edge strip that captures the interactive swipe-back. */
const SWIPE_BACK_EDGE_WIDTH = 20;

/** Left-to-right tab order, used to pick the crossfade direction. */
const TAB_ORDER: readonly HostTabId[] = ['family', 'chat', 'me'];
const tabIndexOf = (tab: HostTabId) => TAB_ORDER.indexOf(tab);

interface TabTransition {
  from: HostTabId;
  to: HostTabId;
  /** +1 moving right (family -> chat -> me), -1 moving left. */
  direction: 1 | -1;
}

interface TabPageViewProps {
  tab: HostTabId;
  activeTab: HostTabId;
  transition: TabTransition | null;
  progress: SharedValue<number>;
  reduceMotion: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}

/**
 * One keep-alive tab page. Its animated style is a pure function of
 * the shared transition progress: incoming fades/slides in above the
 * outgoing page, uninvolved pages sit at opacity 0. Inactive pages
 * leave the touch and accessibility trees.
 */
function TabPageView({
  tab,
  activeTab,
  transition,
  progress,
  reduceMotion,
  style,
  children,
}: TabPageViewProps) {
  const isActive = activeTab === tab;
  const animatedStyle = useAnimatedStyle(() => {
    if (!transition) {
      return { opacity: tab === activeTab ? 1 : 0, zIndex: tab === activeTab ? 1 : 0 };
    }
    if (tab === transition.to) {
      return {
        opacity: progress.value,
        zIndex: 2,
        transform: [
          {
            translateX: reduceMotion
              ? 0
              : interpolate(progress.value, [0, 1], [transition.direction * 12, 0]),
          },
        ],
      };
    }
    if (tab === transition.from) {
      return {
        opacity: interpolate(progress.value, [0, 1], [1, 0]),
        zIndex: 1,
        transform: [
          {
            translateX: reduceMotion
              ? 0
              : interpolate(progress.value, [0, 1], [0, -transition.direction * 12]),
          },
        ],
      };
    }
    return { opacity: 0, zIndex: 0 };
  }, [transition, activeTab, tab, progress, reduceMotion]);

  return (
    <Animated.View
      style={[style, animatedStyle]}
      pointerEvents={isActive ? 'auto' : 'none'}
      accessibilityElementsHidden={!isActive}
      importantForAccessibility={isActive ? 'auto' : 'no-hide-descendants'}
    >
      {children}
    </Animated.View>
  );
}

/**
 * Generic plugin page assembler: render a plugin's `route` slot with the
 * PluginContext created by the host (docs/2026-12-24-ai-chat-plugin-design.md §10).
 * `embedded` is forwarded so tab-mounted routes can skip the bottom
 * safe-area inset owned by the shell tab bar; `bottomContentInset`
 * additionally reserves room for the overlay tab bar at the page's
 * bottom content edge (the page ground still bleeds to the screen edge).
 */
function PluginRouteHost({
  host,
  pluginId,
  onBack,
  embedded = false,
  bottomContentInset = 0,
}: {
  host: HostBootstrap;
  pluginId: string;
  onBack: () => void;
  embedded?: boolean;
  bottomContentInset?: number;
}) {
  const theme = useTheme();
  const plugin = host.registry.getPlugin(pluginId);
  const Route = host.registry.getSlotComponent(pluginId, 'route');
  const ctx = useMemo(
    () => host.createContext(plugin.manifest),
    [host, plugin],
  );

  useEffect(() => {
    return () => ctx.disposeContext();
  }, [ctx]);

  const styles = StyleSheet.create({
    empty: {
      padding: theme.spacing.lg,
      color: theme.color.text.secondary,
      fontSize: theme.fontSize.md,
    },
  });

  // A route is a full page and owns its single header (e.g. chat: back +
  // session drawer + model selector); the host only supplies navigation
  // via onBack. Rendering a host AppBar here too stacked two title bars,
  // and wrapping it in Screen would double-apply the safe-area insets
  // (the route renders its own Screen).
  if (Route) {
    return (
      <Route
        ctx={ctx}
        onBack={onBack}
        embedded={embedded}
        bottomContentInset={bottomContentInset}
      />
    );
  }

  return (
    <Screen
      header={
        <AppBar
          title={plugin.manifest.name}
          leading={
            <IconButton
              variant="well"
              accessibilityLabel="返回"
              onPress={onBack}
              icon={<AppIcon name="chevron-left" />}
            />
          }
        />
      }
    >
      <Text style={styles.empty}>该插件没有页面。</Text>
    </Screen>
  );
}

/**
 * Host assembler for a plugin `settings` slot, pushed over the profile
 * tab. The settings body renders its own canvas scroll surface, so the
 * host supplies the Screen scaffold and AppBar header.
 */
function PluginSettingsHost({
  host,
  pluginId,
  onBack,
}: {
  host: HostBootstrap;
  pluginId: string;
  onBack: () => void;
}) {
  const theme = useTheme();
  const plugin = host.registry.getPlugin(pluginId);
  const Settings = host.registry.getSlotComponent(pluginId, 'settings');
  const ctx = useMemo(
    () => host.createContext(plugin.manifest),
    [host, plugin],
  );

  useEffect(() => {
    return () => ctx.disposeContext();
  }, [ctx]);

  const styles = StyleSheet.create({
    empty: {
      padding: theme.spacing.lg,
      color: theme.color.text.secondary,
      fontSize: theme.fontSize.md,
    },
  });

  return (
    <Screen
      header={
        <AppBar
          // The chat plugin's settings page hosts the app-wide gateway
          // defaults, so its title names that scope instead of the
          // plugin; other plugins keep the generic "<name>设置".
          title={
            pluginId === CHAT_PLUGIN_ID
              ? '模型网关配置'
              : `${plugin.manifest.name}设置`
          }
          leading={
            <IconButton
              variant="well"
              accessibilityLabel="返回我的"
              onPress={onBack}
              icon={<AppIcon name="chevron-left" />}
            />
          }
        />
      }
    >
      {Settings ? (
        <Settings ctx={ctx} />
      ) : (
        <Text style={styles.empty}>该插件没有设置页。</Text>
      )}
    </Screen>
  );
}

/** Placeholder shown on a tab page while the host is still booting. */
function TabLoadingPlaceholder({ message }: { message: string }) {
  const theme = useTheme();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        message: {
          padding: theme.spacing.lg,
          ...theme.typography.body,
          color: theme.color.text.secondary,
        },
      }),
    [theme],
  );
  return (
    <Screen ground="transparent" bottomInset={false}>
      <Text style={styles.message}>{message}</Text>
    </Screen>
  );
}

function HostShell() {
  const theme = useTheme();
  const insets = useSafeInsets();
  const [host, setHost] = useState<HostBootstrap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gatewayCount, setGatewayCount] = useState<number | null>(null);
  // Chat is the landing tab: mount it up front so cold start goes
  // straight to the last session (the plugin restores its most
  // recently used session from storage) instead of the dashboard.
  const [activeTab, setActiveTab] = useState<HostTabId>('chat');
  const [mountedTabs, setMountedTabs] = useState<Record<HostTabId, boolean>>({
    family: true,
    chat: true,
    me: false,
  });
  const [secondary, setSecondary] = useState<SecondaryPage>(null);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const { width: windowWidth } = useWindowDimensions();
  // Page-transition animation state (shared values + motion tokens):
  // `tabProgress` 0->1 drives the outgoing/incoming crossfade,
  // `secondaryProgress` 0->1 drives the pushed page's slide-in (and
  // the tab layer's parallax retreat behind it), and `tabBarProgress`
  // 0->1 drives the tab bar sliding/fading instead of mounting.
  const [tabTransition, setTabTransition] = useState<TabTransition | null>(
    null,
  );
  const reduceMotion = useReduceMotion();
  const tabProgress = useSharedValue(1);
  const secondaryProgress = useSharedValue(0);
  const secondaryClosingRef = useRef(false);
  const swipeDragBase = useSharedValue(1);
  // Landing tab is chat, where the bar is hidden, so it starts at 0.
  const tabBarProgress = useSharedValue(0);

  useEffect(() => {
    let cancelled = false;
    getHost()
      .then(async (bootstrapped) => {
        if (cancelled) return;
        setHost(bootstrapped);
        const profiles = await bootstrapped.services.ai
          .getProfiles()
          .catch(() => []);
        if (!cancelled) {
          setGatewayCount(profiles.length);
        }
      })
      .catch((bootError: unknown) => {
        if (!cancelled) {
          setError(
            bootError instanceof Error ? bootError.message : String(bootError),
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // The tab bar hides while the keyboard is up so it never squeezes
  // the chat composer (Android resize) or floats over the keyboard.
  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', () =>
      setKeyboardVisible(true),
    );
    const hideSub = Keyboard.addListener('keyboardDidHide', () =>
      setKeyboardVisible(false),
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        root: {
          flex: 1,
          backgroundColor: theme.color.canvas,
        },
        pages: {
          flex: 1,
        },
        page: {
          position: 'absolute',
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
        },
        tabBarHost: {
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
        },
        secondaryLayer: {
          position: 'absolute',
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          zIndex: 20,
        },
        swipeBackEdge: {
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: 0,
          width: SWIPE_BACK_EDGE_WIDTH,
        },
      }),
    [theme],
  );

  const settleTabTransition = useCallback((tab: HostTabId) => {
    setTabTransition((cur) => (cur?.to === tab ? null : cur));
  }, []);

  const changeTab = useCallback(
    (tab: HostTabId) => {
      if (tab === activeTab) return;
      const direction: 1 | -1 =
        tabIndexOf(tab) > tabIndexOf(activeTab) ? 1 : -1;
      cancelAnimation(tabProgress);
      tabProgress.value = 0;
      setTabTransition({ from: activeTab, to: tab, direction });
      setActiveTab(tab);
      setMountedTabs((prev) =>
        prev[tab] ? prev : { ...prev, [tab]: true },
      );
      tabProgress.value = withTiming(
        1,
        {
          duration: reduceMotion
            ? theme.motion.duration.quick
            : theme.motion.duration.base,
          easing: ReanimatedEasing.bezier(...theme.motion.easing.out),
        },
        (finished) => {
          if (finished) {
            runOnJS(settleTabTransition)(tab);
          }
        },
      );
    },
    [activeTab, reduceMotion, theme, tabProgress, settleTabTransition],
  );

  // Leaving the chat tab: the chat header's chevron (and Android
  // hardware back below) return here, to the family home tab where
  // the tab bar reappears. Dismiss the keyboard first so it does
  // not float over the destination page.
  const backFromChat = useCallback(() => {
    Keyboard.dismiss();
    changeTab('family');
  }, [changeTab]);

  // Pushed secondary pages slide in over the tab layer (which retreats
  // slightly, see the pages container below). Closing animates out
  // first and only then unmounts, so the exit mirrors the entrance;
  // the closing ref makes a second back press during the exit a no-op.
  const openSecondary = (page: Exclude<SecondaryPage, null>) => {
    cancelAnimation(secondaryProgress);
    secondaryClosingRef.current = false;
    secondaryProgress.value = 0;
    setSecondary(page);
    secondaryProgress.value = withTiming(1, {
      duration: reduceMotion
        ? theme.motion.duration.quick
        : theme.motion.duration.page,
      easing: ReanimatedEasing.bezier(...theme.motion.easing.standard),
    });
  };

  const finishCloseSecondary = useCallback(() => {
    setSecondary(null);
    secondaryClosingRef.current = false;
  }, []);

  const closeSecondary = useCallback(() => {
    if (!secondary || secondaryClosingRef.current) return;
    secondaryClosingRef.current = true;
    secondaryProgress.value = withTiming(
      0,
      {
        duration: reduceMotion
          ? theme.motion.duration.quick
          : theme.motion.duration.page,
        easing: ReanimatedEasing.bezier(...theme.motion.easing.standard),
      },
      (finished) => {
        if (finished) {
          runOnJS(finishCloseSecondary)();
        }
      },
    );
  }, [
    secondary,
    reduceMotion,
    theme,
    secondaryProgress,
    finishCloseSecondary,
  ]);

  // A swipe grab cancels any in-flight close so springing back to the
  // open page re-arms the normal close paths.
  const resetSecondaryClosing = useCallback(() => {
    secondaryClosingRef.current = false;
  }, []);

  // Interactive swipe-back: a rightward drag from the pushed page's
  // leading edge moves it with the finger on the UI thread (the tab
  // layer's parallax follows the same progress value); releasing past
  // the fraction / fling threshold closes through the normal animated
  // exit, otherwise the page springs back. The 8px activation offset
  // keeps vertical scrolls starting on the edge with the scroller.
  const swipeBackGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(!reduceMotion)
        .activeOffsetX(8)
        .onBegin(() => {
          cancelAnimation(secondaryProgress);
          runOnJS(resetSecondaryClosing)();
          swipeDragBase.value = secondaryProgress.value;
        })
        .onUpdate((event) => {
          const next =
            swipeDragBase.value -
            event.translationX / Math.max(windowWidth, 1);
          secondaryProgress.value = Math.min(1, Math.max(0, next));
        })
        .onEnd((event) => {
          if (
            event.translationX > windowWidth * SWIPE_BACK_CLOSE_FRACTION ||
            (event.translationX > 24 && event.velocityX > SWIPE_BACK_VELOCITY)
          ) {
            runOnJS(closeSecondary)();
          } else {
            secondaryProgress.value = withSpring(1, {
              damping: 20,
              stiffness: 180,
            });
          }
        }),
    [
      closeSecondary,
      reduceMotion,
      resetSecondaryClosing,
      windowWidth,
      secondaryProgress,
      swipeDragBase,
    ],
  );

  const openPlugin = (pluginId: string) => {
    // The center tab hosts the chat route as a kept-alive page, so
    // dashboard entries for it switch tabs instead of pushing a
    // second instance over the shell.
    if (pluginId === CHAT_PLUGIN_ID) {
      changeTab('chat');
    } else {
      openSecondary({ kind: 'plugin', pluginId });
    }
  };

  // Android hardware/gesture back mirrors the on-screen navigation
  // (previously nothing handled it, so it exited the app): close a
  // pushed secondary page, else leave the chat tab exactly like its
  // header chevron — with the tab bar hidden there, that chevron is
  // the only visible way out, and the two must agree. On the family/
  // me root tabs the press falls through to the system (exit).
  // Visible RN Modals (session drawer, model picker) consume the
  // press natively before this JS handler runs.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      // Keyboard up: the first press only dismisses it (Android
      // convention); the next press navigates as below.
      if (keyboardVisible) {
        Keyboard.dismiss();
        return true;
      }
      if (secondary) {
        closeSecondary();
        return true;
      }
      if (activeTab === 'chat') {
        backFromChat();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [secondary, activeTab, keyboardVisible, backFromChat, closeSecondary]);

  let secondaryContent: ReactNode = null;
  if (secondary?.kind === 'gallery') {
    secondaryContent = <Gallery onBack={closeSecondary} />;
  } else if (host && secondary?.kind === 'plugin') {
    secondaryContent = (
      <PluginRouteHost
        host={host}
        pluginId={secondary.pluginId}
        onBack={closeSecondary}
      />
    );
  } else if (host && secondary?.kind === 'pluginSettings') {
    secondaryContent = (
      <PluginSettingsHost
        host={host}
        pluginId={secondary.pluginId}
        onBack={closeSecondary}
      />
    );
  }

  // The tab bar overlays the pages (absolute, transparent margins),
  // so tab pages reserve this much at their bottom content edge:
  // safe-area inset + shell bottom margin + pill + center protrusion
  // + a breathing gap. The page grounds still bleed to the screen
  // edge behind the bar. Collapses to 0 while the keyboard is up
  // (the bar slides away then, and the composer hugs the keyboard).
  // On the chat tab the bar stays hidden entirely (focused
  // conversation surface; the chat header's back button — and
  // Android hardware back, see backFromChat — return to the family
  // tab), so its reserve collapses to just the safe-area
  // inset — the composer keeps its own bottom margin on top of it,
  // matching the standalone (non-embedded) chat spacing.
  const onChatTab = activeTab === 'chat';
  const tabBarVisible = !keyboardVisible && !onChatTab;
  const tabBarReserve = keyboardVisible
    ? 0
    : onChatTab
      ? insets.bottom
      : insets.bottom +
        theme.spacing.xs * 2 +
        TAB_BAR_PILL_HEIGHT +
        TAB_BAR_CENTER_PROTRUSION;

  // Distance the bar must travel to clear the bottom edge (pill +
  // protruding center button + bottom padding), plus breathing room.
  // The bar stays mounted and slides/fades instead of popping in/out
  // when entering the chat tab or raising the keyboard.
  const tabBarHideOffset =
    TAB_BAR_PILL_HEIGHT +
    TAB_BAR_CENTER_PROTRUSION +
    insets.bottom +
    theme.spacing.xs +
    theme.spacing.sm;

  useEffect(() => {
    tabBarProgress.value = withTiming(tabBarVisible ? 1 : 0, {
      duration: theme.motion.duration.quick,
      easing: ReanimatedEasing.bezier(...theme.motion.easing.out),
    });
  }, [tabBarVisible, theme, tabBarProgress]);

  // Layer styles driven by the shared secondary/tab-bar progress
  // values (the per-tab crossfade lives in TabPageView).
  const tabLayerAnimatedStyle = useAnimatedStyle(
    () => ({
      transform: reduceMotion
        ? []
        : [
            {
              translateX: interpolate(secondaryProgress.value, [0, 1], [0, -16]),
            },
            {
              scale: interpolate(secondaryProgress.value, [0, 1], [1, 0.98]),
            },
          ],
    }),
    [reduceMotion, secondaryProgress],
  );
  const tabBarAnimatedStyle = useAnimatedStyle(
    () => ({
      opacity: tabBarProgress.value,
      transform: reduceMotion
        ? []
        : [
            {
              translateY: interpolate(
                tabBarProgress.value,
                [0, 1],
                [tabBarHideOffset, 0],
              ),
            },
          ],
    }),
    [reduceMotion, tabBarProgress, tabBarHideOffset],
  );
  const secondaryAnimatedStyle = useAnimatedStyle(
    () => ({
      opacity: reduceMotion ? secondaryProgress.value : 1,
      transform: [
        {
          translateX: reduceMotion
            ? 0
            : interpolate(secondaryProgress.value, [0, 1], [windowWidth, 0]),
        },
      ],
    }),
    [reduceMotion, secondaryProgress, windowWidth],
  );

  const tabPage = (tab: HostTabId, content: ReactNode) => (
    <TabPageView
      tab={tab}
      activeTab={activeTab}
      transition={tabTransition}
      progress={tabProgress}
      reduceMotion={reduceMotion}
      style={styles.page}
    >
      {content}
    </TabPageView>
  );

  return (
    <View style={styles.root}>
      {/* One fixed gradient behind every tab page: family/chat pages
          render transparent over it, so tab crossfades animate content
          only and never repaint a second gradient. Pushed secondary
          pages carry their own opaque grounds above it. */}
      <PageGround />
      {/* Tab layer: retreats slightly (parallax) while a secondary
          page is pushed over it. */}
      <Animated.View style={[styles.pages, tabLayerAnimatedStyle]}>
        {tabPage(
          'family',
          <FamilyDashboardScreen
            host={host}
            error={error}
            gatewayCount={gatewayCount}
            bottomContentInset={tabBarReserve}
            onOpenPlugin={openPlugin}
            onOpenGatewaySettings={() =>
              openSecondary({
                kind: 'pluginSettings',
                pluginId: CHAT_PLUGIN_ID,
              })
            }
            isActive={activeTab === 'family'}
          />,
        )}
        {mountedTabs.chat
          ? tabPage(
              'chat',
              host ? (
                <PluginRouteHost
                  host={host}
                  pluginId={CHAT_PLUGIN_ID}
                  embedded
                  bottomContentInset={tabBarReserve}
                  onBack={backFromChat}
                />
              ) : (
                <TabLoadingPlaceholder message="正在启动家庭管家…" />
              ),
            )
          : null}
        {mountedTabs.me
          ? tabPage(
              'me',
              host ? (
                <ProfileScreen
                  host={host}
                  gatewayCount={gatewayCount}
                  bottomContentInset={tabBarReserve}
                  onOpenPluginSettings={(pluginId) =>
                    openSecondary({ kind: 'pluginSettings', pluginId })
                  }
                  onOpenGallery={() => openSecondary({ kind: 'gallery' })}
                  isActive={activeTab === 'me'}
                />
              ) : (
                <TabLoadingPlaceholder message="正在启动家庭管家…" />
              ),
            )
          : null}
      </Animated.View>

      {/* Always mounted; slides/fades away on the chat tab and while
          the keyboard is up instead of popping out of existence. */}
      <Animated.View
        style={[styles.tabBarHost, tabBarAnimatedStyle]}
        pointerEvents={tabBarVisible ? 'auto' : 'none'}
        accessibilityElementsHidden={!tabBarVisible}
        importantForAccessibility={
          tabBarVisible ? 'auto' : 'no-hide-descendants'
        }
      >
        <TabBar activeTab={activeTab} onChange={changeTab} />
      </Animated.View>

      {/* Pushed page layer, above both the tab pages and the bar. */}
      {secondaryContent ? (
        <Animated.View style={[styles.secondaryLayer, secondaryAnimatedStyle]}>
          {secondaryContent}
          {/* Transparent leading-edge strip capturing swipe-back;
              sits above the page content, and its activation offset
              keeps vertical scrolls with the page scroller. */}
          <GestureDetector gesture={swipeBackGesture}>
            <View
              style={styles.swipeBackEdge}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            />
          </GestureDetector>
        </Animated.View>
      ) : null}
    </View>
  );
}

/**
 * Always-mounted status bar (the home branch used to own it, so it
 * unmounted on plugin pages). Icon color follows the scheme explicitly:
 * "auto" rendered white icons on the light header in edge-to-edge mode.
 */
function ThemedStatusBar() {
  const theme = useTheme();
  return <StatusBar style={theme.scheme === 'dark' ? 'light' : 'dark'} />;
}

export default function App() {
  return (
    // GestureHandlerRootView hosts every GestureDetector (swipe-back,
    // sheet/drawer drags). Inside it, native safe-area insets for
    // Screen; initialWindowMetrics seeds the first frame synchronously
    // from native constants (no 0-inset flash).
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <ThemeProvider>
          <ThemedStatusBar />
          <HostShell />
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
