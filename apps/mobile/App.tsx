import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { StatusBar } from 'expo-status-bar';

import { ThemeProvider, useTheme } from '@family-ai/shared-ui';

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
    container: { flex: 1, backgroundColor: theme.color.background },
    back: {
      minHeight: theme.control.minTouchTarget,
      justifyContent: 'center',
      paddingHorizontal: theme.spacing.md,
    },
    backText: { color: theme.color.text.primary, fontSize: theme.fontSize.md },
    empty: {
      padding: theme.spacing.lg,
      color: theme.color.text.secondary,
      fontSize: theme.fontSize.md,
    },
  });

  return (
    <View style={styles.container}>
      <Pressable
        accessibilityRole="button"
        onPress={onBack}
        style={styles.back}
      >
        <Text style={styles.backText}>‹ 返回管家首页</Text>
      </Pressable>
      {Route ? (
        <Route ctx={ctx} />
      ) : (
        <Text style={styles.empty}>该插件没有页面。</Text>
      )}
    </View>
  );
}

function HostShell() {
  const theme = useTheme();
  const [host, setHost] = useState<HostBootstrap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedPluginId, setSelectedPluginId] = useState<string | null>(null);
  const [gatewayCount, setGatewayCount] = useState<number | null>(null);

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
      flex: 1,
      backgroundColor: theme.color.background,
      padding: theme.spacing.lg,
    },
    title: {
      color: theme.color.text.primary,
      fontSize: theme.fontSize.lg,
      fontWeight: '600',
      marginBottom: theme.spacing.sm,
    },
    message: {
      color: theme.color.text.secondary,
      fontSize: theme.fontSize.md,
      lineHeight: 24,
    },
    pluginRow: {
      minHeight: theme.control.minTouchTarget,
      justifyContent: 'center',
      borderBottomWidth: 1,
      borderBottomColor: theme.color.border.subtle,
      paddingVertical: theme.spacing.sm,
    },
    pluginName: {
      color: theme.color.text.primary,
      fontSize: theme.fontSize.md,
      fontWeight: '600',
    },
    pluginMeta: {
      color: theme.color.text.secondary,
      fontSize: theme.fontSize.sm,
      marginTop: theme.spacing.xs,
    },
  });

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
  const gatewayHint =
    gatewayCount === null
      ? ''
      : gatewayCount > 0
        ? `已配置 ${gatewayCount} 个 AI 网关。`
        : '尚未配置 AI 网关：在 apps/mobile/.env.dev 中填入 EXPO_PUBLIC_AI_API_BASE_URL 与 EXPO_PUBLIC_AI_API_KEY 后重新打包。';

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>家庭AI管家</Text>
      {error ? (
        <Text style={styles.message}>宿主启动失败：{error}</Text>
      ) : !host ? (
        <Text style={styles.message}>正在启动家庭管家…</Text>
      ) : plugins.length === 0 ? (
        <Text style={styles.message}>
          宿主核心服务已就绪，暂无已启用的插件。{gatewayHint}
        </Text>
      ) : (
        <>
          {plugins.map((plugin) => (
            <Pressable
              key={plugin.manifest.id}
              accessibilityRole="button"
              onPress={() => setSelectedPluginId(plugin.manifest.id)}
              style={styles.pluginRow}
            >
              <Text style={styles.pluginName}>{plugin.manifest.name}</Text>
              <Text style={styles.pluginMeta}>
                {plugin.manifest.id} · v{plugin.manifest.version}
              </Text>
            </Pressable>
          ))}
          {gatewayHint ? (
            <Text style={[styles.message, { marginTop: theme.spacing.md }]}>
              {gatewayHint}
            </Text>
          ) : null}
        </>
      )}
      <StatusBar style="auto" />
    </ScrollView>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <HostShell />
    </ThemeProvider>
  );
}
