import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import type { ModelInfo } from '@family-ai/plugin-sdk';
import {
  AppIcon,
  Button,
  Chip,
  IconButton,
  ListRow,
  LoadingState,
  Section,
  TextField,
  useTheme,
} from '@family-ai/shared-ui';

import {
  NO_PROFILE_GUIDANCE,
  THINKING_LABELS,
  THINKING_TIPS,
  filterModels,
  normalizeErrorMessage,
  resolveSelectionFallback,
  shortModelName,
} from '../domain';
import { usePluginCtx } from '../runtime';
import type { SettingsSlotProps } from '../types';
import { useAiChat, type UseAiChatResult } from '../useAiChat';
import { ThinkingPicker } from './ThinkingPicker';

/**
 * Settings form body, rendered by the `settings` slot only. The chat
 * page has no in-page copy of these global defaults (they would
 * duplicate the host AI gateway entries); its header picker remains
 * the per-session selection surface.
 *
 * Global defaults live here and only here: default gateway, default
 * model and default thinking depth are saved immediately to plugin
 * settings, and new sessions inherit them (design §5.2). A model picked
 * inside a chat session stays session-scoped (`updateSelection` never
 * writes back to settings). Model lists come from the host's persistent
 * stale-while-revalidate cache, so opening this page shows the last
 * fetched list instantly; the refresh button forces a fresh fetch for
 * that gateway (gateways may be overseas and slow, hence no forced
 * fetch on open). Reached from the host shell's AI gateway entries
 * (family dashboard + My tab).
 */
export function SettingsBody({ chat }: { chat: UseAiChatResult }) {
  const theme = useTheme();
  const { loadModels, refreshModels } = chat;

  // Effective default profile: the stored one when it still exists,
  // else the first profile (same fallback the chat draft uses).
  const effective = useMemo(
    () =>
      resolveSelectionFallback(
        {
          profileId: chat.settings.profileId ?? '',
          modelId: chat.settings.modelId ?? '',
          thinkingLevel: chat.settings.thinkingLevel,
        },
        chat.profiles,
      ),
    [
      chat.settings.profileId,
      chat.settings.modelId,
      chat.settings.thinkingLevel,
      chat.profiles,
    ],
  );
  const profileId = effective.profileId;

  const [models, setModels] = useState<ModelInfo[]>([]);
  // Profile the held `models` belong to ('' = none); switching profile
  // clears instead of ever showing another profile's models.
  const loadedProfileRef = useRef('');
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!chat.profilesLoaded || !profileId) {
      return;
    }
    let cancelled = false;
    if (loadedProfileRef.current !== profileId) {
      setModels([]);
    }
    setLoading(true);
    setLoadError(null);
    setRefreshError(null);
    loadModels(profileId)
      .then(async (loaded) => {
        if (cancelled) {
          return;
        }
        loadedProfileRef.current = profileId;
        setModels(loaded);
        // Converge on the fresh list: joins the host's background
        // revalidation when one is running, returns the fresh cache
        // when already fresh, fetches when stale. No second request.
        const fresh = await refreshModels(profileId);
        if (!cancelled) {
          loadedProfileRef.current = profileId;
          setModels(fresh);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          // A failed refresh keeps the list already on screen; only a
          // profile with nothing loaded yet falls back to error state.
          if (loadedProfileRef.current !== profileId) {
            setModels([]);
          }
          setLoadError(normalizeErrorMessage(error));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [profileId, chat.profilesLoaded, loadModels, refreshModels]);

  const filteredModels = useMemo(
    () => filterModels(models, search),
    [models, search],
  );

  const handleManualRefresh = (): void => {
    if (!profileId || refreshing) {
      return;
    }
    setRefreshing(true);
    setRefreshError(null);
    setLoadError(null);
    refreshModels(profileId, { force: true })
      .then((fresh) => {
        loadedProfileRef.current = profileId;
        setModels(fresh);
      })
      .catch((error: unknown) => {
        // Keep the list already on screen on failure.
        setRefreshError(normalizeErrorMessage(error));
      })
      .finally(() => setRefreshing(false));
  };

  const pickProfile = (id: string): void => {
    if (id === profileId) {
      return;
    }
    setSearch('');
    // The stored default model belonged to the previous gateway.
    chat.updateSettings({ profileId: id, modelId: '' });
  };

  const styles = StyleSheet.create({
    // Canvas ground (same as Screen) so the white section cards sit a
    // level above it — also when rendered as the standalone settings
    // slot without a Screen wrapper.
    container: {
      flex: 1,
      backgroundColor: theme.color.canvas,
    },
    // 'padding' KeyboardAvoidingView host (below): measured-overlap
    // padding on both platforms, same rationale as the chat composer.
    keyboardArea: { flex: 1 },
    content: {
      padding: theme.spacing.lg,
      gap: theme.spacing.lg,
    },
    caption: {
      ...theme.typography.caption,
      marginTop: theme.spacing.xs,
    },
    // Section-leading guidance sits at the card top: no top margin,
    // separated from the control below instead.
    introText: {
      ...theme.typography.caption,
      marginBottom: theme.spacing.sm,
    },
    chipsRow: {
      gap: theme.spacing.sm,
    },
    searchInput: {
      backgroundColor: theme.color.surface.inset,
      marginBottom: theme.spacing.sm,
    },
    modelRefreshRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.sm,
      marginBottom: theme.spacing.xs,
    },
    modelCountText: {
      ...theme.typography.caption,
      color: theme.color.text.tertiary,
      flex: 1,
    },
    loadingRow: {
      alignItems: 'center',
      paddingVertical: theme.spacing.md,
    },
    refreshingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.sm,
      paddingVertical: theme.spacing.xs,
      marginBottom: theme.spacing.xs,
    },
    refreshingText: {
      ...theme.typography.caption,
      color: theme.color.text.tertiary,
    },
    errorText: {
      ...theme.typography.caption,
      color: theme.color.danger.primary,
      paddingVertical: theme.spacing.sm,
    },
    emptyText: {
      ...theme.typography.caption,
      paddingVertical: theme.spacing.sm,
    },
    modelMeta: {
      ...theme.typography.caption,
      borderTopWidth: 1,
      borderColor: theme.color.border.subtle,
      marginTop: theme.spacing.xs,
      paddingTop: theme.spacing.sm,
    },
  });

  if (!chat.ready) {
    return (
      <View style={styles.container}>
        <LoadingState />
      </View>
    );
  }

  const confirmClear = (): void => {
    Alert.alert('清空全部会话', '确定清空全部聊天记录吗？此操作不可恢复。', [
      { text: '取消', style: 'cancel' },
      {
        text: '清空',
        style: 'destructive',
        onPress: () => void chat.clearAllSessions(),
      },
    ]);
  };

  // Stored default model that the gateway no longer returns (delisted):
  // shown above the list so it is never silently dropped (design §5.3).
  const showStaleDefault =
    effective.modelId !== '' &&
    !loading &&
    loadedProfileRef.current === profileId &&
    !models.some((model) => model.id === effective.modelId);

  return (
    <View style={styles.container}>
      {/* Edge-to-edge Android 15+ no longer resizes the window for the
          keyboard, so without this the lower fields (system prompt)
          stay covered when focused; on resize-capable systems the
          measured overlap resolves to 0 padding (see ChatScreen). */}
      <KeyboardAvoidingView style={styles.keyboardArea} behavior="padding">
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
      >
        <Section card title="默认网关与模型">
          <Text style={styles.introText}>
            新会话将使用这里的默认模型；在会话内单独选择的模型只对该会话生效。
          </Text>
          {chat.profiles.length === 0 ? (
            <Text style={styles.caption}>{NO_PROFILE_GUIDANCE}</Text>
          ) : (
            <>
              {chat.profiles.length > 1 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ marginBottom: theme.spacing.sm }}
                  contentContainerStyle={styles.chipsRow}
                >
                  {chat.profiles.map((profile) => (
                    <Chip
                      key={profile.id}
                      label={profile.name}
                      selected={profile.id === profileId}
                      onPress={() => pickProfile(profile.id)}
                    />
                  ))}
                </ScrollView>
              ) : (
                <Text style={styles.introText}>
                  默认网关：{chat.profiles[0]?.name}
                </Text>
              )}
              <TextField
                value={search}
                onChangeText={setSearch}
                placeholder="搜索模型"
                autoCorrect={false}
                style={styles.searchInput}
              />
              <View style={styles.modelRefreshRow}>
                <Text style={styles.modelCountText}>
                  {models.length > 0 ? `共 ${models.length} 个模型` : ''}
                </Text>
                {/* Inline row: plain glyph only. The `well` coin is
                    for top-bar actions; at full 44dp fill it towers
                    over this caption-height row. Touch target stays
                    44dp inside IconButton regardless. */}
                <IconButton
                  icon={
                    <AppIcon
                      name="refresh-cw"
                      size={18}
                      color={theme.color.accent.ink}
                    />
                  }
                  accessibilityLabel="手动刷新模型列表"
                  disabled={loading || refreshing}
                  onPress={handleManualRefresh}
                />
              </View>
              {refreshing ? (
                <View style={styles.refreshingRow}>
                  <ActivityIndicator
                    size="small"
                    color={theme.color.accent.primary}
                  />
                  <Text style={styles.refreshingText}>正在刷新模型列表…</Text>
                </View>
              ) : null}
              {loading && models.length === 0 ? (
                <View style={styles.loadingRow}>
                  <ActivityIndicator color={theme.color.accent.primary} />
                </View>
              ) : loadError && models.length === 0 ? (
                <>
                  <Text style={styles.errorText}>
                    模型列表加载失败：{loadError}
                  </Text>
                  <Button
                    title="重试"
                    variant="secondary"
                    style={{ alignSelf: 'flex-start' }}
                    onPress={handleManualRefresh}
                  />
                </>
              ) : (
                <>
                  {loadError ? (
                    <Text style={styles.errorText}>
                      模型列表刷新失败：{loadError}
                    </Text>
                  ) : null}
                  {refreshError ? (
                    <Text style={styles.errorText}>
                      刷新失败：{refreshError}
                    </Text>
                  ) : null}
                  {showStaleDefault ? (
                    <ListRow
                      title={shortModelName(effective.modelId)}
                      subtitle={`当前默认（已不在列表）：${effective.modelId}，点按清除`}
                      selected
                      hideChevron
                      trailing={
                        <AppIcon
                          name="check"
                          size={18}
                          color={theme.color.accent.primary}
                        />
                      }
                      style={{ marginBottom: theme.spacing.xs }}
                      onPress={() => chat.updateSettings({ modelId: '' })}
                    />
                  ) : null}
                  {filteredModels.length === 0 ? (
                    <Text style={styles.emptyText}>
                      该网关没有返回模型，请检查网关配置后刷新重试。
                    </Text>
                  ) : (
                    <FlatList
                      // Nested in the page's vertical ScrollView: Android
                      // needs nested scrolling on the inner list or the
                      // outer scroller steals every swipe and this model
                      // list cannot be scrolled by gesture.
                      nestedScrollEnabled
                      data={filteredModels}
                      keyExtractor={(model) => model.id}
                      style={{ maxHeight: 240 }}
                      renderItem={({ item }) => (
                        <ListRow
                          title={item.id}
                          subtitle={item.ownedBy || undefined}
                          selected={item.id === effective.modelId}
                          hideChevron
                          trailing={
                            item.id === effective.modelId ? (
                              <AppIcon
                                name="check"
                                size={18}
                                color={theme.color.accent.primary}
                              />
                            ) : undefined
                          }
                          style={{ marginBottom: theme.spacing.xs }}
                          onPress={() =>
                            chat.updateSettings({
                              profileId,
                              modelId: item.id,
                            })
                          }
                        />
                      )}
                    />
                  )}
                  {effective.modelId ? (
                    <Text style={styles.modelMeta}>
                      当前默认模型：{effective.modelId}
                    </Text>
                  ) : (
                    <Text style={styles.modelMeta}>
                      未设置默认模型，新会话将使用该网关返回的第一个模型。
                    </Text>
                  )}
                </>
              )}
            </>
          )}
        </Section>

        <Section card title="默认思考深度">
          <Text style={styles.introText}>
            新会话的默认档位；会话内可单独调整，只对该会话生效。
          </Text>
          <ThinkingPicker
            value={chat.settings.thinkingLevel}
            onChange={(level) =>
              chat.updateSettings({ thinkingLevel: level })
            }
          />
          <Text style={styles.caption}>
            {THINKING_LABELS[chat.settings.thinkingLevel]} ·{' '}
            {THINKING_TIPS[chat.settings.thinkingLevel]}
          </Text>
        </Section>

        <Section card title="系统提示词">
          <TextField
            value={chat.settings.systemPrompt ?? ''}
            onChangeText={(value) =>
              chat.updateSettings({ systemPrompt: value })
            }
            placeholder="留空则不发送系统提示"
            multiline
          />
          <Text style={styles.caption}>修改即时保存。</Text>
        </Section>

        <Section card title="聊天记录">
          <Button title="清空全部会话" variant="danger" onPress={confirmClear} />
        </Section>
      </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

/** Plugin settings page (`settings` slot, design §4). */
export function SettingsScreen(props: SettingsSlotProps) {
  const theme = useTheme();
  const ctx = usePluginCtx(props.ctx);
  const chat = useAiChat(ctx);

  if (!ctx) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: theme.color.canvas,
          padding: theme.spacing.lg,
        }}
      >
        <Text style={{ ...theme.typography.body }}>插件未启用。</Text>
      </View>
    );
  }

  return <SettingsBody chat={chat} />;
}
