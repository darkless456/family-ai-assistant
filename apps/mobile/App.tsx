import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { StatusBar } from 'expo-status-bar';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import {
  APP_ICON_NAMES,
  AppBar,
  AppIcon,
  type AppIconName,
  Banner,
  Button,
  IconButton,
  IconWell,
  ListRow,
  Screen,
  Section,
  ThemeProvider,
  useTheme,
} from '@family-ai/shared-ui';

import { Gallery } from './src/Gallery';
import { getHost, type HostBootstrap } from './src/host/bootstrap';

/**
 * Generic plugin page assembler: render a plugin's `route` slot with the
 * PluginContext created by the host (docs/2026-12-24-ai-chat-plugin-design.md §10).
 */
function PluginRouteHost({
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
    return <Route ctx={ctx} onBack={onBack} />;
  }

  return (
    <Screen
      header={
        <AppBar
          title={plugin.manifest.name}
          leading={
            <IconButton
              accessibilityLabel="返回管家首页"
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

/** Home ground: diagonal cool -> page -> warm gradient from tokens. */
function HomeGradient() {
  const theme = useTheme();
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
      <Defs>
        <LinearGradient id="homeGround" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={theme.color.ground.cool} />
          <Stop
            offset={String(theme.gradient.stops[1])}
            stopColor={theme.color.page}
          />
          <Stop offset="1" stopColor={theme.color.ground.warm} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill="url(#homeGround)" />
    </Svg>
  );
}

/** Host assembler for a plugin `homeCard` slot (dashboard pattern). */
function PluginHomeCardHost({
  host,
  pluginId,
  onPress,
}: {
  host: HostBootstrap;
  pluginId: string;
  onPress: () => void;
}) {
  const plugin = host.registry.getPlugin(pluginId);
  const HomeCard = host.registry.getSlotComponent(pluginId, 'homeCard');
  const ctx = useMemo(
    () => host.createContext(plugin.manifest),
    [host, plugin],
  );

  useEffect(() => {
    return () => ctx.disposeContext();
  }, [ctx]);

  if (!HomeCard) {
    return null;
  }
  return <HomeCard ctx={ctx} onPress={onPress} />;
}

function HostShell() {
  const theme = useTheme();
  const [host, setHost] = useState<HostBootstrap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedPluginId, setSelectedPluginId] = useState<string | null>(null);
  const [gatewayCount, setGatewayCount] = useState<number | null>(null);
  const [showGallery, setShowGallery] = useState(false);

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

  const styles = StyleSheet.create({
    container: {
      flexGrow: 1,
      padding: theme.spacing.lg,
    },
    title: {
      ...theme.typography.title,
    },
    subtitle: {
      ...theme.typography.body,
      color: theme.color.text.secondary,
      marginTop: theme.spacing.xs,
    },
    message: {
      color: theme.color.text.secondary,
      fontSize: theme.fontSize.md,
      lineHeight: 24,
      marginTop: theme.spacing.md,
    },
    cards: {
      gap: theme.spacing.sm,
    },
  });

  if (showGallery) {
    return <Gallery onBack={() => setShowGallery(false)} />;
  }

  if (host && selectedPluginId) {
    return (
      <PluginRouteHost
        host={host}
        pluginId={selectedPluginId}
        onBack={() => setSelectedPluginId(null)}
      />
    );
  }

  const plugins = host ? host.registry.listPlugins() : [];
  const homeCards = host ? host.registry.collectHomeCards() : [];
  const homeCardPluginIds = new Set(homeCards.map((card) => card.pluginId));
  const fallbackPlugins = plugins.filter(
    (plugin) => !homeCardPluginIds.has(plugin.manifest.id),
  );
  const gatewayStatus =
    gatewayCount !== null && gatewayCount > 0
      ? `已配置 ${gatewayCount} 个 AI 网关。`
      : null;
  const gatewayGuidance =
    gatewayCount === 0
      ? '尚未配置 AI 网关：在 apps/mobile/.env.dev 中填入 EXPO_PUBLIC_AI_API_BASE_URL 与 EXPO_PUBLIC_AI_API_KEY 后，用 pnpm start:dev（会自动同步到 .env.local）重新启动；Expo 不直接加载 .env.dev。'
      : '';

  return (
    <Screen>
      <HomeGradient />
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.title}>家庭AI管家</Text>
        <Text style={styles.subtitle}>今天想让管家帮什么忙？</Text>
        {error ? (
          <View style={{ marginTop: theme.spacing.md }}>
            <Banner tone="danger" message={`宿主启动失败：${error}`} />
          </View>
        ) : !host ? (
          <Text style={styles.message}>正在启动家庭管家…</Text>
        ) : plugins.length === 0 ? (
          <Text style={styles.message}>
            宿主核心服务已就绪，暂无已启用的插件。{gatewayGuidance}
          </Text>
        ) : (
          <>
            {gatewayStatus ? (
              <View style={{ marginTop: theme.spacing.md }}>
                <Banner tone="success" message={gatewayStatus} />
              </View>
            ) : null}
            {gatewayGuidance ? (
              <Text style={styles.message}>{gatewayGuidance}</Text>
            ) : null}
            <Section
              title="家庭看板"
              style={{ marginTop: theme.spacing.lg }}
            >
              <View style={styles.cards}>
                {homeCards.map((card) => (
                  <PluginHomeCardHost
                    key={card.pluginId}
                    host={host}
                    pluginId={card.pluginId}
                    onPress={() => setSelectedPluginId(card.pluginId)}
                  />
                ))}
                {fallbackPlugins.map((plugin) => {
                  const manifestIcon = plugin.manifest.icon;
                  const iconName: AppIconName =
                    manifestIcon &&
                    (APP_ICON_NAMES as string[]).includes(manifestIcon)
                      ? (manifestIcon as AppIconName)
                      : 'sparkles';
                  const isChat = iconName === 'message-circle';
                  return (
                    <ListRow
                      key={plugin.manifest.id}
                      title={plugin.manifest.name}
                      subtitle={`${plugin.manifest.id} · v${plugin.manifest.version}`}
                      accessibilityLabel={`打开${plugin.manifest.name}`}
                      leading={
                        <IconWell
                          backgroundColor={
                            isChat
                              ? theme.color.voice.wash
                              : theme.color.accent.wash
                          }
                        >
                          <AppIcon
                            name={iconName}
                            size={20}
                            color={
                              isChat
                                ? theme.color.voice.primary
                                : theme.color.accent.ink
                            }
                          />
                        </IconWell>
                      }
                      onPress={() =>
                        setSelectedPluginId(plugin.manifest.id)
                      }
                    />
                  );
                })}
              </View>
            </Section>
          </>
        )}
        {__DEV__ ? (
          <Button
            title="组件展厅（开发）"
            variant="ghost"
            onPress={() => setShowGallery(true)}
            style={{ marginTop: theme.spacing.lg, alignSelf: 'flex-start' }}
          />
        ) : null}
      </ScrollView>
    </Screen>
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
    <ThemeProvider>
      <ThemedStatusBar />
      <HostShell />
    </ThemeProvider>
  );
}
