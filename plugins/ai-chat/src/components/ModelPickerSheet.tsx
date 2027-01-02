import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import type {
  GatewayProfile,
  ModelInfo,
  RefreshModelsOptions,
  ThinkingLevel,
} from '@family-ai/plugin-sdk';
import {
  AppIcon,
  Button,
  Chip,
  ListRow,
  Section,
  Sheet,
  TextField,
  useTheme,
} from '@family-ai/shared-ui';

import {
  NO_PROFILE_GUIDANCE,
  THINKING_LABELS,
  THINKING_TIPS,
  filterModels,
  normalizeErrorMessage,
  normalizeSelectionForPicker,
  shortModelName,
} from '../domain';
import type { SelectionState } from '../types';
import { ThinkingPicker } from './ThinkingPicker';

export interface ModelPickerSheetProps {
  visible: boolean;
  profiles: readonly GatewayProfile[];
  selection: SelectionState;
  loadModels: (profileId: string) => Promise<ModelInfo[]>;
  refreshModels: (
    profileId: string,
    options?: RefreshModelsOptions,
  ) => Promise<ModelInfo[]>;
  onConfirm: (selection: SelectionState) => void;
  onClose: () => void;
}

/**
 * Two-level model picker with draft/confirm semantics (design §5):
 * profile -> searchable model list + thinking, grouped in cards to
 * match the chat/settings surfaces. No manual model-name entry
 * (removed 2026-12-25 by request); picks come from the gateway list.
 */
export function ModelPickerSheet({
  visible,
  profiles,
  selection,
  loadModels,
  refreshModels,
  onConfirm,
  onClose,
}: ModelPickerSheetProps) {
  const theme = useTheme();
  const [draft, setDraft] = useState<SelectionState>(selection);
  const listRef = useRef<FlatList<ModelInfo>>(null);
  // Model to bring into view once models finish loading for this
  // open/profile; '' means top. Set at open/profile-change only, so
  // later taps/search edits never re-scroll the list.
  const scrollTargetRef = useRef<string>('');
  const scrollDoneRef = useRef(false);
  // Profile the currently held `models` belong to ('' = none). Lets
  // reopening show the last list instantly while refreshing (host
  // cache may be expired -> slow fetch), and switching profile
  // clear instead of ever showing another profile's models.
  const loadedProfileRef = useRef<string>('');
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [pickerNotice, setPickerNotice] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  // reloadTick only moves on explicit retry/manual refresh, so a tick
  // newer than the last effect run means that run must force-fetch.
  const lastReloadTickRef = useRef(0);

  // Fresh draft on the closed -> open transition only (design §5.3
  // normalization); later parent selection changes must not wipe edits.
  const wasVisibleRef = useRef(false);
  useEffect(() => {
    if (visible && !wasVisibleRef.current) {
      const normalized = normalizeSelectionForPicker(selection, profiles);
      setDraft(normalized);
      if (loadedProfileRef.current !== normalized.profileId) {
        setModels([]);
      }
      scrollTargetRef.current = normalized.modelId;
      scrollDoneRef.current = false;
      setSearch('');
      setPickerNotice(null);
    }
    wasVisibleRef.current = visible;
    // selection/profiles are read at open time by design.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const profileId = draft.profileId;
  useEffect(() => {
    if (!visible || !profileId) {
      // Keep the last list for instant reopen (stale-while-revalidate
      // display only; the host cache remains the source of truth).
      return;
    }
    let cancelled = false;
    if (loadedProfileRef.current !== profileId) {
      setModels([]);
    }
    setLoading(true);
    setLoadError(null);
    const force = reloadTick > lastReloadTickRef.current;
    lastReloadTickRef.current = reloadTick;
    loadModels(profileId)
      .then(async (loaded) => {
        if (cancelled) {
          return;
        }
        loadedProfileRef.current = profileId;
        setModels(loaded);
        // listModels may have answered instantly from (stale) cache
        // while the host revalidates in the background; refreshModels
        // joins that same request (or fetches when stale, or returns
        // the fresh cache) so the open sheet converges on the fresh
        // list with no second network call. Retry/manual runs force.
        const fresh = await refreshModels(
          profileId,
          force ? { force: true } : undefined,
        );
        if (!cancelled) {
          loadedProfileRef.current = profileId;
          setModels(fresh);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          // A failed refresh keeps the stale list on screen (Phase A
          // already landed it above); only a profile with nothing
          // loaded yet falls back to the error state.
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
  }, [visible, profileId, loadModels, refreshModels, reloadTick]);

  const filteredModels = useMemo(
    () => filterModels(models, search),
    [models, search],
  );

  const currentModelKnown = models.some((model) => model.id === draft.modelId);
  const showStaleModel = draft.modelId !== '' && !loading && !currentModelKnown;
  const selectedIndex = filteredModels.findIndex(
    (model) => model.id === draft.modelId,
  );

  // Once models for this open/profile are loaded, position the list at
  // the selected model (initial view = current selection). Runs once
  // per open/profile via scrollDoneRef; scrollToIndex failures fall
  // back to onScrollToIndexFailed below (row heights vary, so no
  // getItemLayout estimate).
  useEffect(() => {
    if (!visible || loading || loadError || scrollDoneRef.current) {
      return;
    }
    const target = scrollTargetRef.current;
    const index = target
      ? filteredModels.findIndex((model) => model.id === target)
      : -1;
    scrollDoneRef.current = true;
    if (index > 0) {
      try {
        listRef.current?.scrollToIndex({ index, animated: false });
      } catch {
        // Handled by onScrollToIndexFailed (unmeasured frames).
      }
    } else {
      listRef.current?.scrollToOffset({ offset: 0, animated: false });
    }
  }, [visible, loading, loadError, filteredModels]);

  const styles = StyleSheet.create({
    scrollContent: {
      paddingBottom: theme.spacing.md,
    },
    sectionGap: {
      marginTop: theme.spacing.lg,
    },
    chipsRow: {
      gap: theme.spacing.sm,
    },
    // Inset ground so the search field reads as a field on the card.
    searchInput: {
      backgroundColor: theme.color.surface.inset,
      marginBottom: theme.spacing.sm,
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
    retryButton: {
      alignSelf: 'flex-start',
    },
    // Footer meta inside the model card, set off by a hairline.
    modelMeta: {
      ...theme.typography.caption,
      borderTopWidth: 1,
      borderColor: theme.color.border.subtle,
      marginTop: theme.spacing.xs,
      paddingTop: theme.spacing.sm,
    },
    emptyText: {
      ...theme.typography.caption,
      paddingVertical: theme.spacing.sm,
    },
    errorText: {
      ...theme.typography.caption,
      color: theme.color.danger.primary,
      paddingVertical: theme.spacing.sm,
    },
    thinkingHint: {
      ...theme.typography.caption,
      marginBottom: theme.spacing.sm,
    },
    tipBox: {
      flexDirection: 'row',
      gap: theme.spacing.sm,
      alignItems: 'flex-start',
      backgroundColor: theme.color.accent.wash,
      borderRadius: theme.radius.panel,
      paddingHorizontal: theme.spacing.md,
      paddingVertical: theme.spacing.sm,
      marginTop: theme.spacing.sm,
    },
    tipText: {
      ...theme.typography.caption,
      flex: 1,
      color: theme.color.text.secondary,
    },
    thinkingDesc: {
      ...theme.typography.caption,
      color: theme.color.text.tertiary,
      marginTop: theme.spacing.xs,
    },
    noticeText: {
      ...theme.typography.caption,
      color: theme.color.danger.primary,
      marginTop: theme.spacing.sm,
    },
    confirmButton: {
      marginTop: theme.spacing.md,
    },
  });

  const pickProfile = (id: string): void => {
    setDraft((prev) => ({ ...prev, profileId: id, modelId: '' }));
    // Never flash the previous profile's models under the new one.
    loadedProfileRef.current = '';
    setModels([]);
    scrollTargetRef.current = '';
    scrollDoneRef.current = false;
  };

  const confirm = (): void => {
    if (!draft.profileId) {
      setPickerNotice('请先选择网关配置');
      return;
    }
    if (!draft.modelId.trim()) {
      setPickerNotice('请先选择模型');
      return;
    }
    onConfirm({ ...draft, modelId: draft.modelId.trim() });
    onClose();
  };

  return (
    <Sheet
      visible={visible}
      title="选择模型"
      closeLabel="取消"
      onClose={onClose}
    >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            contentContainerStyle={styles.scrollContent}
          >
            {profiles.length === 0 ? (
              <Text style={styles.emptyText}>{NO_PROFILE_GUIDANCE}</Text>
            ) : (
              <>
                {/* With a single gateway there is nothing to choose, so
                    its card is omitted; draft profile still resolves to
                    that gateway via picker normalization. */}
                {profiles.length > 1 ? (
                  <Section card title="网关配置">
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.chipsRow}
                    >
                      {profiles.map((profile) => (
                        <Chip
                          key={profile.id}
                          label={profile.name}
                          selected={profile.id === draft.profileId}
                          onPress={() => pickProfile(profile.id)}
                        />
                      ))}
                    </ScrollView>
                  </Section>
                ) : null}

                <Section
                  card
                  title="模型"
                  style={profiles.length > 1 ? styles.sectionGap : undefined}
                >
                  <TextField
                    value={search}
                    onChangeText={setSearch}
                    placeholder="搜索模型"
                    autoCorrect={false}
                    style={styles.searchInput}
                  />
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
                        style={styles.retryButton}
                        onPress={() => setReloadTick((tick) => tick + 1)}
                      />
                    </>
                  ) : (
                    <>
                      {loading ? (
                        <View style={styles.refreshingRow}>
                          <ActivityIndicator
                            size="small"
                            color={theme.color.accent.primary}
                          />
                          <Text style={styles.refreshingText}>
                            正在刷新模型列表…
                          </Text>
                        </View>
                      ) : null}
                      {loadError ? (
                        <>
                          <Text style={styles.errorText}>
                            模型列表刷新失败：{loadError}
                          </Text>
                          <Button
                            title="重试"
                            variant="secondary"
                            style={[
                              styles.retryButton,
                              { marginBottom: theme.spacing.sm },
                            ]}
                            onPress={() => setReloadTick((tick) => tick + 1)}
                          />
                        </>
                      ) : null}
                      {showStaleModel ? (
                        <ListRow
                          title={shortModelName(draft.modelId)}
                          subtitle={`当前模型（已不在列表）：${draft.modelId}`}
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
                          onPress={() => setDraft((prev) => ({ ...prev }))}
                        />
                      ) : null}
                      {filteredModels.length === 0 ? (
                        <Text style={styles.emptyText}>
                          该网关没有返回模型，请检查网关配置后重试。
                        </Text>
                      ) : (
                        <FlatList
                          ref={listRef}
                          // This list sits inside the sheet's vertical
                          // ScrollView; without nested scrolling Android
                          // hands the gesture to the outer scroller and
                          // the model list itself cannot be swiped (the
                          // bounded maxHeight keeps it a separate region).
                          nestedScrollEnabled
                          data={filteredModels}
                          keyExtractor={(model) => model.id}
                          style={{ maxHeight: 240 }}
                          initialScrollIndex={
                            selectedIndex > 0 ? selectedIndex : undefined
                          }
                          onScrollToIndexFailed={(info) => {
                            listRef.current?.scrollToOffset({
                              offset: info.averageItemLength * info.index,
                              animated: false,
                            });
                            setTimeout(() => {
                              try {
                                listRef.current?.scrollToIndex({
                                  index: info.index,
                                  animated: false,
                                });
                              } catch {
                                // Sheet closed mid-retry; next open retries.
                              }
                            }, 100);
                          }}
                          renderItem={({ item }) => (
                            <ListRow
                              title={item.id}
                              subtitle={item.ownedBy || undefined}
                              selected={item.id === draft.modelId}
                              hideChevron
                              trailing={
                                item.id === draft.modelId ? (
                                  <AppIcon
                                    name="check"
                                    size={18}
                                    color={theme.color.accent.primary}
                                  />
                                ) : undefined
                              }
                              style={{ marginBottom: theme.spacing.xs }}
                              onPress={() =>
                                setDraft((prev) => ({
                                  ...prev,
                                  modelId: item.id,
                                }))
                              }
                            />
                          )}
                        />
                      )}
                      {draft.modelId ? (
                        <Text style={styles.modelMeta}>
                          已选模型：{draft.modelId}
                        </Text>
                      ) : null}
                    </>
                  )}
                </Section>

                <Section card title="思考深度" style={styles.sectionGap}>
                  <Text style={styles.thinkingHint}>
                    深度越高，AI 越深入分析，但耗时和用量也越高。点选下方档位查看说明。
                  </Text>
                  <ThinkingPicker
                    value={draft.thinkingLevel}
                    onChange={(level: ThinkingLevel) =>
                      setDraft((prev) => ({ ...prev, thinkingLevel: level }))
                    }
                  />
                  <View style={styles.tipBox}>
                    <AppIcon
                      name="sparkles"
                      size={16}
                      color={theme.color.accent.primary}
                    />
                    <Text style={styles.tipText}>
                      {THINKING_LABELS[draft.thinkingLevel]} ·{' '}
                      {THINKING_TIPS[draft.thinkingLevel]}
                    </Text>
                  </View>
                  <Text style={styles.thinkingDesc}>
                    实际是否推理以模型与网关为准。
                  </Text>
                </Section>
              </>
            )}
          </ScrollView>

          {pickerNotice ? (
            <Text style={styles.noticeText}>{pickerNotice}</Text>
          ) : null}
          <Button
            title="确认"
            onPress={confirm}
            style={styles.confirmButton}
          />
    </Sheet>
  );
}
