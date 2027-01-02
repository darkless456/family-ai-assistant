import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  APP_ICON_NAMES,
  AppBar,
  AppIcon,
  type AppIconName,
  Card,
  FadeRise,
  IconWell,
  ListRow,
  Screen,
  Section,
  useTheme,
} from '@family-ai/shared-ui';

import type { HostBootstrap } from './bootstrap';
import type { UpdateCheckStatus } from './useAppUpdate';

/** Chat plugin whose settings page now hosts the gateway defaults UI. */
const CHAT_PLUGIN_ID = 'ai-chat';

export interface ProfileScreenProps {
  host: HostBootstrap;
  gatewayCount: number | null;
  /** Extra bottom padding reserving room for the overlay tab bar. */
  bottomContentInset: number;
  onOpenPluginSettings: (pluginId: string) => void;
  onOpenGallery: () => void;
  /** Installed version label for 关于, e.g. `v0.1.3 · 42`. */
  updateVersionLabel?: string;
  /** Manual update check; the host shell opens the update sheet. */
  onCheckForUpdate?: () => Promise<UpdateCheckStatus>;
  /**
   * Pending optional/forced update's versionName (weak-hint badge):
   * the 当前版本 row advertises it and opens the update sheet.
   */
  pendingUpdateVersionName?: string | null;
  onOpenPendingUpdate?: () => void;
  /**
   * Whether the host shell currently shows this tab; the entrance
   * plays on first activation only. Defaults true.
   */
  isActive?: boolean;
}

/**
 * Host "我的" tab (profile + host settings): account placeholder until
 * the account system lands, then family management and the host-side
 * settings aggregated from plugin `settings` slots. Flat canvas ground
 * per the settings-page convention; every row is a real capability or
 * an honest current-state readout — no fake entries.
 */
export function ProfileScreen({
  host,
  gatewayCount,
  bottomContentInset,
  onOpenPluginSettings,
  onOpenGallery,
  updateVersionLabel,
  onCheckForUpdate,
  pendingUpdateVersionName = null,
  onOpenPendingUpdate,
  isActive = true,
}: ProfileScreenProps) {
  const theme = useTheme();

  const styles = useMemo(
    () =>
      StyleSheet.create({
        content: {
          padding: theme.spacing.lg,
          paddingBottom: theme.spacing.lg + bottomContentInset,
          gap: theme.spacing.lg,
        },
        accountRow: {
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.spacing.md,
        },
        avatar: {
          width: 56,
          height: 56,
          borderRadius: theme.radius.pill,
          backgroundColor: theme.color.accent.wash,
          alignItems: 'center',
          justifyContent: 'center',
        },
        accountTexts: { flex: 1 },
        accountTitle: {
          ...theme.typography.heading,
        },
        accountSubtitle: {
          ...theme.typography.caption,
          marginTop: theme.spacing.xs,
        },
        rows: {
          gap: theme.spacing.xs,
        },
        updateBadge: {
          width: 9,
          height: 9,
          borderRadius: theme.radius.pill,
          backgroundColor: theme.color.danger.primary,
        },
      }),
    [theme, bottomContentInset],
  );

  const plugins = host.registry.listPlugins();
  const enabledCount = host.registry.listEnabledIds().length;
  // The chat plugin's settings page is reached via the AI gateway row
  // above (it now hosts default gateway/model/thinking config), so it
  // is excluded from the generic per-plugin settings rows to avoid two
  // adjacent entries opening the same page.
  const hasChatSettings =
    plugins.some((plugin) => plugin.manifest.id === CHAT_PLUGIN_ID) &&
    Boolean(host.registry.getSlotComponent(CHAT_PLUGIN_ID, 'settings'));
  const settingsPlugins = plugins.filter(
    (plugin) =>
      plugin.manifest.id !== CHAT_PLUGIN_ID &&
      host.registry.getSlotComponent(plugin.manifest.id, 'settings'),
  );
  const gatewaySubtitle =
    gatewayCount === null
      ? '正在读取网关配置…'
      : gatewayCount > 0
        ? `已配置 ${gatewayCount} 个 AI 网关`
        : '尚未配置 AI 网关';

  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] =
    useState<UpdateCheckStatus | null>(null);

  const handleCheckForUpdate = async () => {
    if (!onCheckForUpdate || checkingUpdate) {
      return;
    }
    setCheckingUpdate(true);
    setUpdateResult(null);
    try {
      setUpdateResult(await onCheckForUpdate());
    } catch {
      setUpdateResult('error');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const updateSubtitle = checkingUpdate
    ? '正在检查更新…'
    : updateResult === 'latest'
      ? '已是最新版本'
      : updateResult === 'error'
        ? '检查失败，请检查网络后重试'
        : pendingUpdateVersionName
          ? `发现新版本 v${pendingUpdateVersionName}`
          : updateResult === 'available' || updateResult === 'forced'
            ? '发现新版本'
            : (updateVersionLabel ?? '');

  const pluginWell = (manifestIcon: string | undefined) => {
    const iconName: AppIconName =
      manifestIcon && (APP_ICON_NAMES as string[]).includes(manifestIcon)
        ? (manifestIcon as AppIconName)
        : 'sparkles';
    const isChat = iconName === 'message-circle';
    return (
      <IconWell
        backgroundColor={
          isChat ? theme.color.voice.wash : theme.color.accent.wash
        }
      >
        <AppIcon
          name={iconName}
          size={20}
          color={isChat ? theme.color.voice.primary : theme.color.accent.ink}
        />
      </IconWell>
    );
  };

  const neutralWell = (icon: AppIconName) => (
    <IconWell backgroundColor={theme.color.surface.inset}>
      <AppIcon name={icon} size={20} color={theme.color.text.secondary} />
    </IconWell>
  );

  return (
    <Screen
      bottomInset={false}
      header={<AppBar title="我的" />}
    >
      <ScrollView contentContainerStyle={styles.content}>
        <FadeRise active={isActive} index={0}>
        <Card>
          <View style={styles.accountRow}>
            <View style={styles.avatar}>
              <AppIcon
                name="circle-user-round"
                size={28}
                color={theme.color.accent.ink}
              />
            </View>
            <View style={styles.accountTexts}>
              <Text style={styles.accountTitle}>本机成员</Text>
              <Text style={styles.accountSubtitle}>
                未登录 · 账号系统即将推出
              </Text>
            </View>
          </View>
        </Card>
        </FadeRise>

        <FadeRise active={isActive} index={1}>
        <Section card title="家庭管理">
          <View style={styles.rows}>
            <ListRow
              title="家庭成员"
              subtitle="单成员模式 · 多成员即将推出"
              leading={neutralWell('users-round')}
            />
            <ListRow
              title="插件管理"
              subtitle={`共 ${plugins.length} 个插件 · 已启用 ${enabledCount} 个`}
              leading={neutralWell('layout-grid')}
            />
          </View>
        </Section>
        </FadeRise>

        <FadeRise active={isActive} index={2}>
        <Section card title="管家设置">
          <View style={styles.rows}>
            <ListRow
              title="AI 网关"
              subtitle={gatewaySubtitle}
              accessibilityLabel={
                hasChatSettings ? '打开模型网关配置' : undefined
              }
              leading={
                <IconWell backgroundColor={theme.color.accent.wash}>
                  <AppIcon
                    name="sliders-horizontal"
                    size={20}
                    color={theme.color.accent.ink}
                  />
                </IconWell>
              }
              onPress={
                hasChatSettings
                  ? () => onOpenPluginSettings(CHAT_PLUGIN_ID)
                  : undefined
              }
            />
            {settingsPlugins.map((plugin) => (
              <ListRow
                key={plugin.manifest.id}
                title={`${plugin.manifest.name}设置`}
                subtitle="插件设置"
                accessibilityLabel={`打开${plugin.manifest.name}设置`}
                leading={pluginWell(plugin.manifest.icon)}
                onPress={() => onOpenPluginSettings(plugin.manifest.id)}
              />
            ))}
          </View>
        </Section>
        </FadeRise>

        {onCheckForUpdate ? (
          <FadeRise active={isActive} index={3}>
          <Section card title="关于">
            <View style={styles.rows}>
              <ListRow
                title="当前版本"
                subtitle={updateSubtitle}
                leading={neutralWell('sparkles')}
                accessibilityLabel={
                  pendingUpdateVersionName && onOpenPendingUpdate
                    ? `当前版本 ${updateSubtitle}，点击查看更新`
                    : `当前版本 ${updateSubtitle}`
                }
                onPress={
                  pendingUpdateVersionName && onOpenPendingUpdate
                    ? onOpenPendingUpdate
                    : undefined
                }
                trailing={
                  pendingUpdateVersionName ? (
                    <View style={styles.updateBadge} />
                  ) : undefined
                }
              />
              <ListRow
                title="检查更新"
                subtitle={checkingUpdate ? '正在检查更新…' : undefined}
                leading={neutralWell('refresh-cw')}
                disabled={checkingUpdate}
                onPress={() => void handleCheckForUpdate()}
                accessibilityLabel="检查更新"
              />
            </View>
          </Section>
          </FadeRise>
        ) : null}

        {__DEV__ ? (
          <FadeRise active={isActive} index={4}>
          <Section card title="开发">
            <ListRow
              title="组件展厅（开发）"
              subtitle="仅开发环境可见"
              leading={neutralWell('menu')}
              onPress={onOpenGallery}
            />
          </Section>
          </FadeRise>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
