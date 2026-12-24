import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import type {
  GatewayProfile,
  ModelInfo,
  ThinkingLevel,
} from '@family-ai/plugin-sdk';
import { useTheme } from '@family-ai/shared-ui';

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
    container: {
      flex: 1,
      justifyContent: 'flex-end',
    },
    backdrop: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: theme.color.text.primary,
      opacity: 0.35,
    },
    sheet: {
      maxHeight: '88%',
      backgroundColor: theme.color.surface.sheet,
      borderTopLeftRadius: theme.radius.sheet,
      borderTopRightRadius: theme.radius.sheet,
      padding: theme.spacing.lg,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: theme.spacing.md,
    },
    title: {
      ...theme.typography.title,
    },
    closeText: {
      ...theme.typography.body,
      color: theme.color.accent.ink,
    },
    sectionLabel: {
      ...theme.typography.group,
      marginTop: theme.spacing.md,
      marginBottom: theme.spacing.sm,
    },
    chipsRow: {
      gap: theme.spacing.sm,
    },
    chip: {
      minHeight: theme.control.minTouchTarget,
      justifyContent: 'center',
      paddingHorizontal: theme.spacing.md,
      borderRadius: theme.radius.pill,
      borderWidth: 1,
      borderColor: theme.color.border.subtle,
      backgroundColor: theme.color.surface.secondary,
    },
    chipSelected: {
      borderColor: theme.color.accent.primary,
      backgroundColor: theme.color.accent.wash,
    },
    chipText: {
      ...theme.typography.group,
      color: theme.color.text.secondary,
    },
    chipTextSelected: {
      color: theme.color.accent.ink,
    },
    input: {
      borderWidth: 1,
      borderColor: theme.color.border.subtle,
      borderRadius: theme.radius.panel,
      backgroundColor: theme.color.surface.primary,
      paddingHorizontal: theme.spacing.md,
      paddingVertical: theme.spacing.sm,
      color: theme.color.text.primary,
      marginBottom: theme.spacing.sm,
    },
    modelRow: {
      minHeight: theme.control.minTouchTarget,
      justifyContent: 'center',
      paddingHorizontal: theme.spacing.md,
      borderRadius: theme.radius.panel,
    },
    modelRowSelected: {
      backgroundColor: theme.color.accent.wash,
    },
    modelText: {
      ...theme.typography.body,
    },
    modelMeta: {
      ...theme.typography.caption,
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
    retryText: {
      ...theme.typography.group,
      color: theme.color.accent.ink,
    },
    manualRow: {
      flexDirection: 'row',
      gap: theme.spacing.sm,
      alignItems: 'center',
      marginTop: theme.spacing.sm,
    },
    manualInput: {
      flex: 1,
      borderWidth: 1,
      borderColor: theme.color.border.subtle,
      borderRadius: theme.radius.panel,
      backgroundColor: theme.color.surface.primary,
      paddingHorizontal: theme.spacing.md,
      paddingVertical: theme.spacing.sm,
      color: theme.color.text.primary,
    },
    smallButton: {
      minHeight: theme.control.minTouchTarget,
      justifyContent: 'center',
      paddingHorizontal: theme.spacing.md,
      borderRadius: theme.radius.panel,
      backgroundColor: theme.color.surface.inset,
    },
    smallButtonText: {
      ...theme.typography.group,
      color: theme.color.text.primary,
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
      minHeight: theme.control.minTouchTarget,
      borderRadius: theme.radius.panel,
      backgroundColor: theme.color.accent.primary,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: theme.spacing.lg,
    },
    confirmText: {
      ...theme.typography.body,
      color: theme.color.accent.onAccent,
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
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.container}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="关闭模型选择"
          onPress={onClose}
          style={styles.backdrop}
        />
        <View style={styles.sheet}>
          <View style={styles.headerRow}>
            <Text style={styles.title}>选择模型</Text>
            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              hitSlop={theme.spacing.sm}
            >
              <Text style={styles.closeText}>取消</Text>
            </Pressable>
          </View>

          <ScrollView>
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
                  {profiles.map((profile) => {
                    const selected = profile.id === draft.profileId;
                    return (
                      <Pressable
                        key={profile.id}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => pickProfile(profile.id)}
                        style={[styles.chip, selected && styles.chipSelected]}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            selected && styles.chipTextSelected,
                          ]}
                        >
                          {profile.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <Text style={styles.sectionLabel}>模型</Text>
                <TextInput
                  value={search}
                  onChangeText={setSearch}
                  placeholder="搜索模型"
                  placeholderTextColor={theme.color.text.tertiary}
                  autoCorrect={false}
                  style={[
                    styles.input,
                    { fontSize: theme.typography.body.fontSize },
                  ]}
                />
                {loading ? (
                  <ActivityIndicator color={theme.color.accent.primary} />
                ) : loadError ? (
                  <>
                    <Text style={styles.errorText}>
                      模型列表加载失败：{loadError}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setReloadTick((tick) => tick + 1)}
                      hitSlop={theme.spacing.sm}
                    >
                      <Text style={styles.retryText}>重试</Text>
                    </Pressable>
                  </>
                ) : (
                  <>
                    {showStaleModel ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ selected: true }}
                        onPress={() =>
                          setDraft((prev) => ({ ...prev }))
                        }
                        style={[styles.modelRow, styles.modelRowSelected]}
                      >
                        <Text style={styles.modelText}>
                          {shortModelName(draft.modelId)}
                        </Text>
                        <Text style={styles.modelMeta}>
                          当前模型（已不在列表）：{draft.modelId}
                        </Text>
                      </Pressable>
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
                        renderItem={({ item }) => {
                          const selected = item.id === draft.modelId;
                          return (
                            <Pressable
                              accessibilityRole="button"
                              accessibilityState={{ selected }}
                              onPress={() =>
                                setDraft((prev) => ({
                                  ...prev,
                                  modelId: item.id,
                                }))
                              }
                              style={[
                                styles.modelRow,
                                selected && styles.modelRowSelected,
                              ]}
                            >
                              <Text style={styles.modelText} numberOfLines={1}>
                                {item.id}
                              </Text>
                              {item.ownedBy ? (
                                <Text style={styles.modelMeta}>
                                  {item.ownedBy}
                                </Text>
                              ) : null}
                            </Pressable>
                          );
                        }}
                      />
                    )}
                  </>
                )}

                <View style={styles.manualRow}>
                  <TextInput
                    value={manual}
                    onChangeText={setManual}
                    placeholder="手动输入模型名"
                    placeholderTextColor={theme.color.text.tertiary}
                    autoCorrect={false}
                    autoCapitalize="none"
                    style={[
                      styles.manualInput,
                      { fontSize: theme.typography.body.fontSize },
                    ]}
                  />
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      const value = manual.trim();
                      if (value) {
                        setDraft((prev) => ({ ...prev, modelId: value }));
                        setPickerNotice(null);
                      }
                    }}
                    style={styles.smallButton}
                  >
                    <Text style={styles.smallButtonText}>使用</Text>
                  </Pressable>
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
          <Pressable
            accessibilityRole="button"
            onPress={confirm}
            style={styles.confirmButton}
          >
            <Text style={styles.confirmText}>确认</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
