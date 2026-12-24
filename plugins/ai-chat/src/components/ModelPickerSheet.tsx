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
  ThinkingLevel,
} from '@family-ai/plugin-sdk';
import {
  Button,
  Chip,
  ListRow,
  Sheet,
  TextField,
  useTheme,
} from '@family-ai/shared-ui';

import {
  NO_PROFILE_GUIDANCE,
  THINKING_DESCRIPTIONS,
  THINKING_LABELS,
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
  onConfirm: (selection: SelectionState) => void;
  onClose: () => void;
}

/**
 * Two-level model picker with draft/confirm semantics (design §5):
 * profile -> searchable model list (manual entry on failure) + thinking.
 */
export function ModelPickerSheet({
  visible,
  profiles,
  selection,
  loadModels,
  onConfirm,
  onClose,
}: ModelPickerSheetProps) {
  const theme = useTheme();
  const [draft, setDraft] = useState<SelectionState>(selection);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [manual, setManual] = useState('');
  const [pickerNotice, setPickerNotice] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  // Fresh draft on the closed -> open transition only (design §5.3
  // normalization); later parent selection changes must not wipe edits.
  const wasVisibleRef = useRef(false);
  useEffect(() => {
    if (visible && !wasVisibleRef.current) {
      setDraft(normalizeSelectionForPicker(selection, profiles));
      setSearch('');
      setManual('');
      setPickerNotice(null);
    }
    wasVisibleRef.current = visible;
    // selection/profiles are read at open time by design.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const profileId = draft.profileId;
  useEffect(() => {
    if (!visible || !profileId) {
      setModels([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    loadModels(profileId)
      .then((loaded) => {
        if (!cancelled) {
          setModels(loaded);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setModels([]);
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
  }, [visible, profileId, loadModels, reloadTick]);

  const filteredModels = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) {
      return models;
    }
    return models.filter((model) => model.id.toLowerCase().includes(keyword));
  }, [models, search]);

  const currentModelKnown = models.some((model) => model.id === draft.modelId);
  const showStaleModel = draft.modelId !== '' && !loading && !currentModelKnown;

  const styles = StyleSheet.create({
    sectionLabel: {
      ...theme.typography.group,
      marginTop: theme.spacing.md,
      marginBottom: theme.spacing.sm,
    },
    chipsRow: {
      gap: theme.spacing.sm,
    },
    searchInput: {
      marginBottom: theme.spacing.sm,
    },
    modelMeta: {
      ...theme.typography.caption,
      marginTop: theme.spacing.sm,
    },
    emptyText: {
      ...theme.typography.caption,
      paddingVertical: theme.spacing.md,
    },
    errorText: {
      ...theme.typography.caption,
      color: theme.color.danger.primary,
      paddingVertical: theme.spacing.sm,
    },
    manualRow: {
      flexDirection: 'row',
      gap: theme.spacing.sm,
      alignItems: 'center',
      marginTop: theme.spacing.sm,
    },
    manualInput: {
      flex: 1,
    },
    thinkingDesc: {
      ...theme.typography.caption,
      marginTop: theme.spacing.sm,
    },
    noticeText: {
      ...theme.typography.caption,
      color: theme.color.danger.primary,
      marginTop: theme.spacing.sm,
    },
    confirmButton: {
      marginTop: theme.spacing.lg,
    },
  });

  const pickProfile = (id: string): void => {
    setDraft((prev) => ({ ...prev, profileId: id, modelId: '' }));
  };

  const confirm = (): void => {
    if (!draft.profileId) {
      setPickerNotice('请先选择网关配置');
      return;
    }
    if (!draft.modelId.trim()) {
      setPickerNotice('请选择模型或手动输入模型名');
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
          >
            {profiles.length === 0 ? (
              <Text style={styles.emptyText}>{NO_PROFILE_GUIDANCE}</Text>
            ) : (
              <>
                <Text style={styles.sectionLabel}>网关配置</Text>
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

                <Text style={styles.sectionLabel}>模型</Text>
                <TextField
                  value={search}
                  onChangeText={setSearch}
                  placeholder="搜索模型"
                  autoCorrect={false}
                  style={styles.searchInput}
                />
                {loading ? (
                  <ActivityIndicator color={theme.color.accent.primary} />
                ) : loadError ? (
                  <>
                    <Text style={styles.errorText}>
                      模型列表加载失败：{loadError}
                    </Text>
                    <Button
                      title="重试"
                      variant="ghost"
                      onPress={() => setReloadTick((tick) => tick + 1)}
                    />
                  </>
                ) : (
                  <>
                    {showStaleModel ? (
                      <ListRow
                        title={shortModelName(draft.modelId)}
                        subtitle={`当前模型（已不在列表）：${draft.modelId}`}
                        selected
                        hideChevron
                        style={{ marginBottom: theme.spacing.xs }}
                        onPress={() => setDraft((prev) => ({ ...prev }))}
                      />
                    ) : null}
                    {filteredModels.length === 0 ? (
                      <Text style={styles.emptyText}>
                        该网关没有返回模型，可在下方手动输入模型名。
                      </Text>
                    ) : (
                      <FlatList
                        data={filteredModels}
                        keyExtractor={(model) => model.id}
                        style={{ maxHeight: 240 }}
                        renderItem={({ item }) => (
                          <ListRow
                            title={item.id}
                            subtitle={item.ownedBy || undefined}
                            selected={item.id === draft.modelId}
                            hideChevron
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
                  </>
                )}

                <View style={styles.manualRow}>
                  <TextField
                    value={manual}
                    onChangeText={setManual}
                    placeholder="手动输入模型名"
                    autoCorrect={false}
                    autoCapitalize="none"
                    style={styles.manualInput}
                  />
                  <Button
                    title="使用"
                    variant="secondary"
                    onPress={() => {
                      const value = manual.trim();
                      if (value) {
                        setDraft((prev) => ({ ...prev, modelId: value }));
                        setPickerNotice(null);
                      }
                    }}
                  />
                </View>
                {draft.modelId ? (
                  <Text style={styles.modelMeta}>
                    已选模型：{draft.modelId}
                  </Text>
                ) : null}

                <Text style={styles.sectionLabel}>思考深度</Text>
                <ThinkingPicker
                  value={draft.thinkingLevel}
                  onChange={(level: ThinkingLevel) =>
                    setDraft((prev) => ({ ...prev, thinkingLevel: level }))
                  }
                />
                <Text style={styles.thinkingDesc}>
                  {THINKING_LABELS[draft.thinkingLevel]} ·{' '}
                  {THINKING_DESCRIPTIONS[draft.thinkingLevel]}。实际是否推理以模型与网关为准。
                </Text>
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
