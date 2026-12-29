import { useEffect, useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  APP_ICON_NAMES,
  AppIcon,
  type AppIconName,
  Banner,
  FadeRise,
  IconWell,
  ListRow,
  Screen,
  Section,
  useTheme,
} from '@family-ai/shared-ui';

import type { HostBootstrap } from './bootstrap';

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

export interface FamilyDashboardScreenProps {
  host: HostBootstrap | null;
  error: string | null;
  gatewayCount: number | null;
  /** Extra bottom padding reserving room for the overlay tab bar. */
  bottomContentInset: number;
  /** Host decides routing: the chat plugin switches tabs, others push. */
  onOpenPlugin: (pluginId: string) => void;
  /** Opens the model gateway configuration (chat plugin settings page). */
  onOpenGatewaySettings?: () => void;
  /**
   * Whether the host shell currently shows this tab. The dashboard is
   * mounted at cold start behind the chat landing tab, so its entrance
   * waits for first activation instead of playing unseen. Defaults true.
   */
  isActive?: boolean;
}

/**
 * Host home dashboard (family tab): aggregates plugin `homeCard` slots
 * over the gradient ground. Extracted from the original HostShell home
 * branch; content and styling are unchanged apart from routing out
 * through `onOpenPlugin` and the bottom inset owned by the tab shell.
 */
export function FamilyDashboardScreen({
  host,
  error,
  gatewayCount,
  bottomContentInset,
  onOpenPlugin,
  onOpenGatewaySettings,
  isActive = true,
}: FamilyDashboardScreenProps) {
  const theme = useTheme();

  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: {
          flexGrow: 1,
          padding: theme.spacing.lg,
          paddingBottom: theme.spacing.lg + bottomContentInset,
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
      }),
    [theme, bottomContentInset],
  );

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
    // Transparent ground: the host shell paints one fixed gradient
    // behind its tab pages, so this page crossfades over it instead
    // of repainting its own gradient on every tab switch.
    <Screen ground="transparent" bottomInset={false}>
      <ScrollView contentContainerStyle={styles.container}>
        <FadeRise active={isActive} index={0}>
          <Text style={styles.title}>家庭AI管家</Text>
          <Text style={styles.subtitle}>今天想让管家帮什么忙？</Text>
        </FadeRise>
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
            {onOpenGatewaySettings ? (
              <FadeRise active={isActive} index={1}>
              <Section
                card
                title="AI 网关"
                style={{ marginTop: theme.spacing.lg }}
              >
                <ListRow
                  title="模型网关配置"
                  subtitle={
                    gatewayCount === null
                      ? '正在读取网关配置…'
                      : gatewayCount > 0
                        ? `已配置 ${gatewayCount} 个 AI 网关，点击设置默认模型`
                        : '尚未配置 AI 网关，点击查看配置引导'
                  }
                  accessibilityLabel="打开模型网关配置"
                  leading={
                    <IconWell backgroundColor={theme.color.accent.wash}>
                      <AppIcon
                        name="sliders-horizontal"
                        size={20}
                        color={theme.color.accent.ink}
                      />
                    </IconWell>
                  }
                  onPress={onOpenGatewaySettings}
                />
              </Section>
              </FadeRise>
            ) : null}
            <Section
              title="家庭看板"
              style={{ marginTop: theme.spacing.lg }}
            >
              <View style={styles.cards}>
                {homeCards.map((card, cardIndex) => (
                  <FadeRise
                    key={card.pluginId}
                    active={isActive}
                    index={cardIndex + 2}
                  >
                    <PluginHomeCardHost
                      host={host}
                      pluginId={card.pluginId}
                      onPress={() => onOpenPlugin(card.pluginId)}
                    />
                  </FadeRise>
                ))}
                {fallbackPlugins.map((plugin, pluginIndex) => {
                  const manifestIcon = plugin.manifest.icon;
                  const iconName: AppIconName =
                    manifestIcon &&
                    (APP_ICON_NAMES as string[]).includes(manifestIcon)
                      ? (manifestIcon as AppIconName)
                      : 'sparkles';
                  const isChat = iconName === 'message-circle';
                  return (
                    <FadeRise
                      key={plugin.manifest.id}
                      active={isActive}
                      index={homeCards.length + 2 + pluginIndex}
                    >
                    <ListRow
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
                      onPress={() => onOpenPlugin(plugin.manifest.id)}
                    />
                    </FadeRise>
                  );
                })}
              </View>
            </Section>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
