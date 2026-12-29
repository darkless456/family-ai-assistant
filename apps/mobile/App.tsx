import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { BackHandler, Keyboard, StyleSheet, Text, View } from 'react-native';

import { StatusBar } from 'expo-status-bar';
import {
  SafeAreaProvider,
  initialWindowMetrics,
} from 'react-native-safe-area-context';

import {
  AppBar,
  AppIcon,
  IconButton,
  Screen,
  ThemeProvider,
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
    <Screen ground="gradient" bottomInset={false}>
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
        pageHidden: {
          display: 'none',
        },
      }),
    [theme],
  );

  const changeTab = useCallback((tab: HostTabId) => {
    setActiveTab(tab);
    setMountedTabs((prev) =>
      prev[tab] ? prev : { ...prev, [tab]: true },
    );
  }, []);

  // Leaving the chat tab: the chat header's chevron (and Android
  // hardware back below) return here, to the family home tab where
  // the tab bar reappears. Dismiss the keyboard first so it does
  // not float over the destination page.
  const backFromChat = useCallback(() => {
    Keyboard.dismiss();
    changeTab('family');
  }, [changeTab]);

  const openPlugin = (pluginId: string) => {
    // The center tab hosts the chat route as a kept-alive page, so
    // dashboard entries for it switch tabs instead of pushing a
    // second instance over the shell.
    if (pluginId === CHAT_PLUGIN_ID) {
      changeTab('chat');
    } else {
      setSecondary({ kind: 'plugin', pluginId });
    }
  };

  const closeSecondary = () => setSecondary(null);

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
  }, [secondary, activeTab, keyboardVisible, backFromChat]);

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
  // (the bar unmounts then, and the composer hugs the keyboard).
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

  const tabPage = (tab: HostTabId, content: ReactNode) => (
    <View
      style={[styles.page, activeTab === tab ? null : styles.pageHidden]}
      pointerEvents={activeTab === tab ? 'auto' : 'none'}
    >
      {content}
    </View>
  );

  return (
    <View style={styles.root}>
      {secondaryContent ?? (
        <>
          <View style={styles.pages}>
            {tabPage(
              'family',
              <FamilyDashboardScreen
                host={host}
                error={error}
                gatewayCount={gatewayCount}
                bottomContentInset={tabBarReserve}
                onOpenPlugin={openPlugin}
                onOpenGatewaySettings={() =>
                  setSecondary({
                    kind: 'pluginSettings',
                    pluginId: CHAT_PLUGIN_ID,
                  })
                }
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
                        setSecondary({ kind: 'pluginSettings', pluginId })
                      }
                      onOpenGallery={() =>
                        setSecondary({ kind: 'gallery' })
                      }
                    />
                  ) : (
                    <TabLoadingPlaceholder message="正在启动家庭管家…" />
                  ),
                )
              : null}
          </View>
          {tabBarVisible ? (
            <TabBar activeTab={activeTab} onChange={changeTab} />
          ) : null}
        </>
      )}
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
    // Native safe-area insets for Screen; initialWindowMetrics seeds the
    // first frame synchronously from native constants (no 0-inset flash).
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <ThemeProvider>
        <ThemedStatusBar />
        <HostShell />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
