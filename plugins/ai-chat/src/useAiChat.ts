import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type {
  ChatMessageInput,
  GatewayProfile,
  ModelInfo,
  PluginContext,
  RefreshModelsOptions,
  StoredAttachment,
} from '@family-ai/plugin-sdk';

import {
  appendDraftAttachment,
  buildHistoryWithAttachments,
  cleanGeneratedTitle,
  createId,
  findPrecedingUserIndex,
  isProfileAvailable,
  makeTitle,
  MAX_ATTACHMENTS_PER_MESSAGE,
  mergeSettings,
  normalizeErrorMessage,
  resetMessageForRetry,
  resolveSelectionFallback,
  sendableImages,
  upsertSession,
  DEFAULT_TITLE,
} from './domain';
import { runStreamWithAutoRetry } from './streamRetry';
import { AiChatStorage } from './storage';
import type {
  AiChatSettings,
  AttachmentProgress,
  ChatSession,
  ChatStoredMessage,
  ImageSendProgress,
  SelectionState,
} from './types';

export interface UseAiChatResult {
  ready: boolean;
  permissionDenied: boolean;
  profiles: GatewayProfile[];
  profilesLoaded: boolean;
  settings: AiChatSettings;
  sessions: ChatSession[];
  activeSessionId: string | null;
  activeSession: ChatSession | null;
  messages: ChatStoredMessage[];
  selection: SelectionState;
  /** Unsent composer text, persisted across restarts until sent. */
  draftText: string;
  /** Unsent composer images (metadata refs), persisted like the draft. */
  draftAttachments: StoredAttachment[];
  sending: boolean;
  /**
   * Image-send progress for the in-flight reply: local preparation
   * (per-image count), then the gateway upload until the first delta.
   * Null for text-only sends and once generation starts.
   */
  sendProgress: ImageSendProgress | null;
  /** Batch progress while picked images are compressed/stored into the draft. */
  pickProgress: AttachmentProgress | null;
  notice: string | null;
  needsReselect: boolean;
  loadModels: (profileId: string) => Promise<ModelInfo[]>;
  refreshModels: (
    profileId: string,
    options?: RefreshModelsOptions,
  ) => Promise<ModelInfo[]>;
  updateSettings: (patch: Partial<AiChatSettings>) => void;
  updateSelection: (patch: Partial<SelectionState>) => void;
  updateDraftText: (text: string) => void;
  /** Pick images from the library into the composer draft (capped). */
  pickImages: () => Promise<void>;
  removeDraftAttachment: (attachmentId: string) => void;
  selectSession: (sessionId: string) => Promise<void>;
  newSession: () => void;
  deleteSession: (sessionId: string) => Promise<void>;
  clearAllSessions: () => Promise<void>;
  send: (
    text: string,
    attachments?: readonly StoredAttachment[],
  ) => Promise<boolean>;
  stop: () => void;
  retry: (messageId: string) => Promise<boolean>;
  clearNotice: () => void;
  consumeNeedsReselect: () => void;
}

function selectionFromSettings(
  settings: AiChatSettings,
  profiles: readonly Pick<GatewayProfile, 'id'>[],
): SelectionState {
  return resolveSelectionFallback(
    {
      profileId: settings.profileId ?? '',
      modelId: settings.modelId ?? '',
      thinkingLevel: settings.thinkingLevel,
    },
    profiles,
  );
}

function selectionFromSession(session: ChatSession): SelectionState {
  return {
    profileId: session.profileId,
    modelId: session.modelId,
    thinkingLevel: session.thinkingLevel,
  };
}

export function useAiChat(ctx: PluginContext | null): UseAiChatResult {
  const storage = useMemo(
    () => (ctx ? new AiChatStorage(ctx.storage) : null),
    [ctx],
  );

  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<AiChatSettings>(() =>
    mergeSettings(null),
  );
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatStoredMessage[]>([]);
  const [selection, setSelection] = useState<SelectionState>({
    profileId: '',
    modelId: '',
    thinkingLevel: 'medium',
  });
  const [profiles, setProfiles] = useState<GatewayProfile[]>([]);
  const [profilesLoaded, setProfilesLoaded] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [draftAttachments, setDraftAttachments] = useState<
    StoredAttachment[]
  >([]);
  const [sending, setSending] = useState(false);
  const [sendProgress, setSendProgress] = useState<ImageSendProgress | null>(
    null,
  );
  const [pickProgress, setPickProgress] = useState<AttachmentProgress | null>(
    null,
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [needsReselect, setNeedsReselect] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const sendingRef = useRef(false);
  const titleGenInFlightRef = useRef<Set<string>>(new Set());
  // Profiles whose model list was already warmed this mount (prefetch).
  const warmedProfilesRef = useRef<Set<string>>(new Set());
  // Serializes draft saves so rapid keystrokes cannot land out of
  // order and resurrect older text on restart.
  const draftSaveRef = useRef<Promise<void>>(Promise.resolve());
  const draftAttachmentsRef = useRef<StoredAttachment[]>([]);
  const draftAttachmentsSaveRef = useRef<Promise<void>>(Promise.resolve());
  // Synchronous re-entry guard for pickImages (state lags a render).
  const pickingRef = useRef(false);

  const permissionDenied = ctx ? !ctx.hasPermission('ai.use') : false;
  const activeSession =
    sessions.find((session) => session.id === activeSessionId) ?? null;

  const recoverMessages = async (
    sessionId: string,
  ): Promise<ChatStoredMessage[]> => {
    if (!storage) {
      return [];
    }
    const loaded = await storage.loadMessages(sessionId);
    if (!loaded.some((message) => message.status === 'streaming')) {
      return loaded;
    }
    // Interrupted mid-stream (design §9): persist as aborted on recovery.
    const recovered = loaded.map((message) =>
      message.status === 'streaming'
        ? { ...message, status: 'aborted' as const }
        : message,
    );
    await storage.saveMessages(sessionId, recovered).catch(() => undefined);
    return recovered;
  };

  // Initial load: settings, session index, profiles, active session.
  useEffect(() => {
    if (!ctx || !storage) {
      setReady(false);
      return;
    }
    let cancelled = false;
    (async () => {
      const loadedSettings = await storage.loadSettings();
      if (cancelled) return;
      setSettings(loadedSettings);

      setDraftText(await storage.loadDraftText());
      if (cancelled) return;

      const loadedAttachments = await storage.loadDraftAttachments();
      draftAttachmentsRef.current = loadedAttachments;
      setDraftAttachments(loadedAttachments);
      if (cancelled) return;

      const index = await storage.loadSessionIndex();
      if (cancelled) return;

      let profileList: GatewayProfile[] = [];
      if (ctx.hasPermission('ai.use')) {
        try {
          profileList = await ctx.ai.getProfiles();
        } catch {
          profileList = [];
        }
      }
      if (cancelled) return;
      setProfiles(profileList);
      setProfilesLoaded(true);

      const first = index[0];
      if (first) {
        setSessions(index);
        setActiveSessionId(first.id);
        const recovered = await recoverMessages(first.id);
        if (cancelled) return;
        setMessages(recovered);
        setSelection(selectionFromSession(first));
      } else {
        setSessions([]);
        setActiveSessionId(null);
        setMessages([]);
        setSelection(selectionFromSettings(loadedSettings, profileList));
      }
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
    // recoverMessages reads stable storage from closure; run once per ctx.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx, storage]);

  // Warm the host model cache once per profile as soon as chat is
  // ready (fire-and-forget), and fill a missing modelId with the
  // profile's first model from the same fetch (design §5.2). Without
  // the warm-up, the first picker open on a returning session (whose
  // modelId is already set) paid a cold gateway request behind a
  // spinner; now the fetch overlaps the user reading/typing. The
  // host dedupes concurrent listModels calls per profile.
  useEffect(() => {
    if (
      !ctx ||
      !ready ||
      !profilesLoaded ||
      permissionDenied ||
      !selection.profileId
    ) {
      return;
    }
    const profileId = selection.profileId;
    if (warmedProfilesRef.current.has(profileId)) {
      return;
    }
    warmedProfilesRef.current.add(profileId);
    let cancelled = false;
    ctx.ai
      .listModels(profileId)
      .then((models) => {
        if (cancelled || !models[0]) {
          return;
        }
        setSelection((prev) =>
          prev.profileId === profileId && prev.modelId === ''
            ? { ...prev, modelId: models[0].id }
            : prev,
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [
    ctx,
    ready,
    profilesLoaded,
    permissionDenied,
    selection.profileId,
    selection.modelId,
  ]);

  const loadModels = useCallback(
    async (profileId: string): Promise<ModelInfo[]> => {
      if (!ctx || !profileId) {
        return [];
      }
      // Always pass profileId explicitly (design §5.1); host serves its
      // persistent cache stale-while-revalidate, so this resolves
      // instantly whenever any list was ever fetched for the profile.
      return ctx.ai.listModels(profileId);
    },
    [ctx],
  );

  const refreshModels = useCallback(
    async (
      profileId: string,
      options?: RefreshModelsOptions,
    ): Promise<ModelInfo[]> => {
      if (!ctx || !profileId) {
        return [];
      }
      // Awaited convergence/manual refresh: joins the host's background
      // revalidation when one is running, fetches when stale, and with
      // `force` bypasses the fresh window (manual refresh button).
      return ctx.ai.refreshModels(profileId, options);
    },
    [ctx],
  );

  // Persist unsent composer text so it survives restarts; saves are
  // serialized through draftSaveRef so rapid keystrokes land in order.
  const persistDraftText = (text: string): void => {
    if (!storage) {
      return;
    }
    draftSaveRef.current = draftSaveRef.current
      .then(() => storage.saveDraftText(text))
      .catch(() => undefined);
  };

  const updateDraftText = (text: string): void => {
    setDraftText(text);
    persistDraftText(text);
  };

  const persistDraftAttachments = (next: StoredAttachment[]): void => {
    draftAttachmentsRef.current = next;
    setDraftAttachments(next);
    if (!storage) {
      return;
    }
    draftAttachmentsSaveRef.current = draftAttachmentsSaveRef.current
      .then(() => storage.saveDraftAttachments(next))
      .catch(() => undefined);
  };

  const removeDraftAttachment = (attachmentId: string): void => {
    persistDraftAttachments(
      draftAttachmentsRef.current.filter(
        (attachment) => attachment.id !== attachmentId,
      ),
    );
  };

  /**
   * Pick images via the host file service into the composer draft:
   * each pick is compressed/deduped/stored by `prepareAttachment`
   * first, so the draft only ever holds private-store refs. Capped at
   * MAX_ATTACHMENTS_PER_MESSAGE and deduped by attachment id.
   */
  const pickImages = async (): Promise<void> => {
    if (!ctx || !storage || sendingRef.current || pickingRef.current) {
      return;
    }
    pickingRef.current = true;
    try {
      const picked = await ctx.files.pickImages();
      if (picked.length === 0) {
        return;
      }
      setPickProgress({ done: 0, total: picked.length });
      let merged = [...draftAttachmentsRef.current];
      let exceeded = false;
      for (const [index, file] of picked.entries()) {
        const attachment = await ctx.files.prepareAttachment(file);
        const step = appendDraftAttachment(merged, attachment);
        merged = step.attachments;
        exceeded ||= step.exceeded;
        // Publish each prepared image immediately: its thumbnail shows
        // while the rest are still compressing/storing, and a failure
        // mid-batch keeps the images already prepared.
        persistDraftAttachments(merged);
        setPickProgress({ done: index + 1, total: picked.length });
      }
      if (exceeded) {
        setNotice(
          `每条消息最多发送 ${MAX_ATTACHMENTS_PER_MESSAGE} 张图片`,
        );
      }
    } catch (error) {
      setNotice(normalizeErrorMessage(error));
    } finally {
      pickingRef.current = false;
      setPickProgress(null);
    }
  };

  const updateSettings = (patch: Partial<AiChatSettings>): void => {
    const next = mergeSettings({ ...settings, ...patch });
    setSettings(next);
    storage
      ?.saveSettings(next)
      .catch((error: unknown) =>
        setNotice(normalizeErrorMessage(error)),
      );
  };

  const updateSelection = (patch: Partial<SelectionState>): void => {
    const next = { ...selection, ...patch };
    setSelection(next);
    // Session-scoped only (design §5.2): a confirmed choice sticks to
    // the active session, or stays as the in-memory draft that the
    // first send freezes into the new session. It must NOT rewrite the
    // global defaults in settings — those change only explicitly on
    // the settings page, so new sessions keep inheriting the configured
    // default instead of whatever was last picked in some chat.
    if (!activeSession || !storage) {
      return;
    }
    const updated: ChatSession = {
      ...activeSession,
      profileId: next.profileId,
      modelId: next.modelId,
      thinkingLevel: next.thinkingLevel,
      // Selecting in this session counts as using it: keep it the
      // most-recent session so re-entering chat lands back on it.
      updatedAt: Date.now(),
    };
    setSessions((prev) => upsertSession(prev, updated));
    storage
      .upsertSession(updated)
      .then(setSessions)
      .catch((error: unknown) =>
        setNotice(normalizeErrorMessage(error)),
      );
  };

  const persistActiveMessages = async (): Promise<void> => {
    if (storage && activeSessionId) {
      await storage
        .saveMessages(activeSessionId, messages)
        .catch(() => undefined);
    }
  };

  const selectSession = async (sessionId: string): Promise<void> => {
    if (!storage || sendingRef.current || sessionId === activeSessionId) {
      return;
    }
    const target = sessions.find((session) => session.id === sessionId);
    if (!target) {
      return;
    }
    await persistActiveMessages();
    // Opening a session counts as using it (same rationale as
    // updateSelection): bump updatedAt so the most-recent-first
    // index head that cold start restores is this session, not
    // whichever session was last messaged in.
    const touched: ChatSession = { ...target, updatedAt: Date.now() };
    setSessions(
      await storage
        .upsertSession(touched)
        .catch(() => upsertSession(sessions, touched)),
    );
    const recovered = await recoverMessages(sessionId);
    setActiveSessionId(sessionId);
    setMessages(recovered);
    setSelection(selectionFromSession(touched));
  };

  /**
   * Reset the selection to the gateway defaults currently in storage.
   * The settings page runs its own `useAiChat` instance and saves the
   * defaults there, while this (keep-alive) chat instance only loaded
   * `settings` once at mount — so the in-state copy goes stale within
   * an app run and a new session would silently inherit the old
   * defaults (in practice the previous session's model). Always
   * re-read storage at the moment a fresh draft starts; the read is
   * MMKV-backed and resolves in a microtask, before any further tap
   * can interleave a competing picker choice.
   */
  const resetSelectionToStoredDefaults = async (): Promise<void> => {
    if (!storage) {
      setSelection(selectionFromSettings(settings, profiles));
      return;
    }
    const fresh = await storage.loadSettings().catch(() => settings);
    setSettings(fresh);
    setSelection(selectionFromSettings(fresh, profiles));
  };

  const newSession = (): void => {
    if (sendingRef.current) {
      return;
    }
    void persistActiveMessages();
    // Already composing a draft (no active session): keep its picked
    // selection. Leaving a real session always resets to the global
    // defaults from settings (design §5.2) — freshly re-read, see
    // resetSelectionToStoredDefaults above.
    const wasDraft = !activeSessionId;
    setActiveSessionId(null);
    setMessages([]);
    if (!wasDraft) {
      void resetSelectionToStoredDefaults();
    }
  };

  const deleteSession = async (sessionId: string): Promise<void> => {
    if (!storage || (sendingRef.current && sessionId === activeSessionId)) {
      return;
    }
    const remaining = await storage.deleteSession(sessionId);
    setSessions(remaining);
    if (sessionId === activeSessionId) {
      setActiveSessionId(null);
      setMessages([]);
      void resetSelectionToStoredDefaults();
    }
  };

  const clearAllSessions = async (): Promise<void> => {
    if (!storage || sendingRef.current) {
      return;
    }
    await storage.clearSessions();
    setSessions([]);
    setActiveSessionId(null);
    setMessages([]);
    void resetSelectionToStoredDefaults();
  };

  const runStream = async (
    session: ChatSession,
    initial: ChatStoredMessage[],
    assistantId: string,
    history: ChatMessageInput[],
    imageTotal = 0,
  ): Promise<ChatStoredMessage[]> => {
    if (!ctx) {
      return initial;
    }
    let current = initial;
    const apply = (patch: Partial<ChatStoredMessage>): void => {
      current = current.map((message) =>
        message.id === assistantId ? { ...message, ...patch } : message,
      );
      setMessages(current);
    };

    // One controller spans every attempt (and the backoff waits between
    // them), so 停止 cancels both an in-flight request and a pending
    // retry. The auto-retry loop itself lives in streamRetry.ts (pure,
    // unit-tested); here we only mirror its buffers/outcome into state.
    const controller = new AbortController();
    abortRef.current = controller;
    sendingRef.current = true;
    setSending(true);
    // The request body (base64 images inline) is now uploading; the
    // first streamed delta below clears this back to plain generation.
    if (imageTotal > 0) {
      setSendProgress({ phase: 'uploading', done: imageTotal, total: imageTotal });
    }
    try {
      const outcome = await runStreamWithAutoRetry({
        streamChat: (callbacks) =>
          ctx.ai.streamChat(
            {
              profileId: session.profileId,
              model: session.modelId,
              thinkingLevel: session.thinkingLevel,
              messages: history,
              signal: controller.signal,
            },
            callbacks,
          ),
        signal: controller.signal,
        onContent: (text) => {
          setSendProgress(null);
          apply({ text });
        },
        onReasoning: (reasoning) => {
          setSendProgress(null);
          apply({ reasoning });
        },
        onRetryScheduled: (retryCount) => {
          // A retry re-uploads the whole request body (images included).
          if (imageTotal > 0) {
            setSendProgress({
              phase: 'uploading',
              done: imageTotal,
              total: imageTotal,
            });
          }
          apply({ retryCount });
        },
      });
      const retryCount =
        outcome.retryCount > 0 ? outcome.retryCount : undefined;
      if (outcome.status === 'done') {
        apply({
          text: outcome.content,
          reasoning: outcome.reasoning || undefined,
          status: 'done',
          modelId: outcome.model ?? session.modelId,
          finishReason: outcome.finishReason,
          error: undefined,
          retryCount,
        });
      } else if (outcome.status === 'error') {
        apply({
          status: 'error',
          error: normalizeErrorMessage(outcome.error),
          retryCount,
        });
      } else {
        apply({ status: 'aborted', error: undefined, retryCount });
      }
    } finally {
      sendingRef.current = false;
      setSending(false);
      setSendProgress(null);
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
    return current;
  };

  // AI session title (Codex-style): after the first exchange completes,
  // ask the session model (thinking off, temperature 0) to summarize a
  // short title from that exchange. Fire-and-forget with a 15s timeout:
  // the local heuristic title stays unless the model returns a clean
  // one, and chat is never blocked. `session.title` is the heuristic
  // title captured at trigger time; generation backs off if the stored
  // title changed meanwhile or the session was deleted.
  const generateAiTitle = (
    session: ChatSession,
    firstUserText: string,
    assistantText: string,
  ): void => {
    if (!ctx || !storage || titleGenInFlightRef.current.has(session.id)) {
      return;
    }
    titleGenInFlightRef.current.add(session.id);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    void (async () => {
      try {
        const result = await ctx.ai.streamChat(
          {
            profileId: session.profileId,
            model: session.modelId,
            thinkingLevel: 'off',
            temperature: 0,
            signal: controller.signal,
            messages: [
              {
                role: 'system',
                content:
                  '你是标题生成器。根据下面的对话，用10个字以内概括对话主题作为标题。只输出标题本身，不要引号，不要句尾标点，不要任何解释或前缀。',
              },
              {
                role: 'user',
                content: `用户说：${firstUserText.slice(0, 500)}\n助手回复：${assistantText.slice(0, 500)}`,
              },
            ],
          },
        );
        const cleaned = cleanGeneratedTitle(result.content);
        if (!cleaned) {
          return;
        }
        const index = await storage.loadSessionIndex();
        const current = index.find((entry) => entry.id === session.id);
        if (!current || current.title !== session.title) {
          return;
        }
        setSessions(
          await storage.upsertSession({ ...current, title: cleaned }),
        );
      } catch {
        // Keep the local fallback title.
      } finally {
        clearTimeout(timer);
        titleGenInFlightRef.current.delete(session.id);
      }
    })();
  };

  const validateSelection = (): boolean => {
    if (profilesLoaded && profiles.length > 0) {
      if (!isProfileAvailable(selection.profileId, profiles)) {
        setSelection(resolveSelectionFallback(selection, profiles));
        setNotice('所选网关配置已不存在，请重新选择模型');
        setNeedsReselect(true);
        return false;
      }
    }
    if (!selection.profileId) {
      setNotice(
        profilesLoaded
          ? '尚未配置 AI 网关，请先选择模型（见页内引导）'
          : '网关配置加载中，请稍候',
      );
      setNeedsReselect(true);
      return false;
    }
    if (!selection.modelId) {
      setNotice('请先选择模型');
      setNeedsReselect(true);
      return false;
    }
    return true;
  };

  const send = async (
    text: string,
    attachments?: readonly StoredAttachment[],
  ): Promise<boolean> => {
    if (!ctx || !storage || sendingRef.current) {
      return false;
    }
    const trimmed = text.trim();
    const images = sendableImages(attachments ?? []);
    if (!trimmed && images.length === 0) {
      return false;
    }
    const { files } = ctx;
    if (!validateSelection()) {
      return false;
    }

    const now = Date.now();
    let session = activeSession;
    let working = messages;
    if (!session) {
      session = {
        id: createId('session', now),
        title: DEFAULT_TITLE,
        profileId: selection.profileId,
        modelId: selection.modelId,
        thinkingLevel: selection.thinkingLevel,
        createdAt: now,
        updatedAt: now,
      };
      setSessions(await storage.upsertSession(session));
      setActiveSessionId(session.id);
      working = [];
    }

    const hasUser = working.some((message) => message.role === 'user');
    const isFirstExchange = !hasUser && session.title === DEFAULT_TITLE;
    session = {
      ...session,
      title: isFirstExchange
        ? trimmed
          ? makeTitle(trimmed)
          : '图片对话'
        : session.title,
      updatedAt: now,
    };
    setSessions(await storage.upsertSession(session));

    const userMessage: ChatStoredMessage = {
      id: createId('msg', now),
      sessionId: session.id,
      role: 'user',
      text: trimmed,
      ...(images.length > 0 ? { attachments: [...images] } : {}),
      status: 'done',
      createdAt: now,
    };
    const assistantMessage: ChatStoredMessage = {
      id: createId('msg', now, Math.random()),
      sessionId: session.id,
      role: 'assistant',
      text: '',
      status: 'streaming',
      modelId: session.modelId,
      thinkingLevel: session.thinkingLevel,
      createdAt: now,
    };
    working = [...working, userMessage, assistantMessage];
    setMessages(working);
    await storage.saveMessages(session.id, working);
    // The text is now a persisted user message, so it is no longer a
    // draft — drop the stored copy here (the composer itself clears
    // when send() resolves). Persisting the clear now means a kill
    // mid-stream cannot resurrect already-sent text on next launch.
    // Same for the draft images just attached to the user message.
    persistDraftText('');
    persistDraftAttachments([]);

    if (images.length > 0) {
      setSendProgress({ phase: 'preparing', done: 0, total: images.length });
    }
    const history = await buildHistoryWithAttachments(
      working,
      settings.systemPrompt,
      (attachment) => files.readAsDataUrl(attachment),
      (done, total) => setSendProgress({ phase: 'preparing', done, total }),
    );
    const final = await runStream(
      session,
      working,
      assistantMessage.id,
      history,
      images.length,
    );
    await storage.saveMessages(session.id, final);
    if (isFirstExchange) {
      const assistant = final.find(
        (message) => message.id === assistantMessage.id,
      );
      if (assistant?.status === 'done' && assistant.text.trim() !== '') {
        generateAiTitle(session, trimmed || '[图片]', assistant.text);
      }
    }
    return true;
  };

  const retry = async (messageId: string): Promise<boolean> => {
    if (!ctx || !storage || sendingRef.current) {
      return false;
    }
    const target = messages.find((message) => message.id === messageId);
    if (
      !target ||
      target.role !== 'assistant' ||
      (target.status !== 'error' && target.status !== 'aborted')
    ) {
      return false;
    }
    const targetIndex = messages.indexOf(target);
    const userIndex = findPrecedingUserIndex(messages, targetIndex);
    if (userIndex < 0) {
      setNotice('找不到对应的提问消息，无法重试');
      return false;
    }
    if (!activeSession || !validateSelection()) {
      return false;
    }

    const requestSession: ChatSession = {
      ...activeSession,
      profileId: selection.profileId,
      modelId: selection.modelId,
      thinkingLevel: selection.thinkingLevel,
    };
    const reset = messages.map((message) =>
      message.id === messageId
        ? resetMessageForRetry(message, selection)
        : message,
    );
    setMessages(reset);
    await storage.saveMessages(requestSession.id, reset);

    const { files } = ctx;
    const retryImageTotal = sendableImages(
      reset[userIndex]?.attachments ?? [],
    ).length;
    if (retryImageTotal > 0) {
      setSendProgress({
        phase: 'preparing',
        done: 0,
        total: retryImageTotal,
      });
    }
    const history = await buildHistoryWithAttachments(
      reset.slice(0, userIndex + 1),
      settings.systemPrompt,
      (attachment) => files.readAsDataUrl(attachment),
      (done, total) => setSendProgress({ phase: 'preparing', done, total }),
    );
    const final = await runStream(
      requestSession,
      reset,
      messageId,
      history,
      retryImageTotal,
    );
    await storage.saveMessages(requestSession.id, final);
    if (userIndex === 0) {
      const assistant = final.find((message) => message.id === messageId);
      const firstUser = reset[userIndex];
      if (
        assistant?.status === 'done' &&
        assistant.text.trim() !== '' &&
        firstUser
      ) {
        generateAiTitle(
          requestSession,
          firstUser.text || '[图片]',
          assistant.text,
        );
      }
    }
    return true;
  };

  const stop = (): void => {
    abortRef.current?.abort();
  };

  return {
    ready,
    permissionDenied,
    profiles,
    profilesLoaded,
    settings,
    sessions,
    activeSessionId,
    activeSession,
    messages,
    selection,
    draftText,
    draftAttachments,
    sending,
    sendProgress,
    pickProgress,
    notice,
    needsReselect,
    loadModels,
    refreshModels,
    updateSettings,
    updateSelection,
    updateDraftText,
    pickImages,
    removeDraftAttachment,
    selectSession,
    newSession,
    deleteSession,
    clearAllSessions,
    send,
    stop,
    retry,
    clearNotice: () => setNotice(null),
    consumeNeedsReselect: () => setNeedsReselect(false),
  };
}
