import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type {
  ChatMessageInput,
  GatewayProfile,
  ModelInfo,
  PluginContext,
} from '@family-ai/plugin-sdk';

import {
  buildHistory,
  createId,
  isProfileAvailable,
  makeTitle,
  mergeSettings,
  normalizeErrorMessage,
  resolveSelectionFallback,
  upsertSession,
  DEFAULT_TITLE,
} from './domain';
import { AiChatStorage } from './storage';
import type {
  AiChatSettings,
  ChatSession,
  ChatStoredMessage,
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
  sending: boolean;
  notice: string | null;
  needsReselect: boolean;
  loadModels: (profileId: string) => Promise<ModelInfo[]>;
  updateSettings: (patch: Partial<AiChatSettings>) => void;
  updateSelection: (patch: Partial<SelectionState>) => void;
  selectSession: (sessionId: string) => Promise<void>;
  newSession: () => void;
  deleteSession: (sessionId: string) => Promise<void>;
  clearAllSessions: () => Promise<void>;
  send: (text: string) => Promise<boolean>;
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
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [needsReselect, setNeedsReselect] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const sendingRef = useRef(false);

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

  // Fill a missing modelId with the profile's first model (design §5.2).
  useEffect(() => {
    if (
      !ctx ||
      !ready ||
      !profilesLoaded ||
      permissionDenied ||
      !selection.profileId ||
      selection.modelId
    ) {
      return;
    }
    const profileId = selection.profileId;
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
      // Always pass profileId explicitly (design §5.1); host caches 5 min.
      return ctx.ai.listModels(profileId);
    },
    [ctx],
  );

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
    if (!activeSession || !storage) {
      return;
    }
    const updated: ChatSession = {
      ...activeSession,
      profileId: next.profileId,
      modelId: next.modelId,
      thinkingLevel: next.thinkingLevel,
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
    const recovered = await recoverMessages(sessionId);
    setActiveSessionId(sessionId);
    setMessages(recovered);
    setSelection(selectionFromSession(target));
  };

  const newSession = (): void => {
    if (sendingRef.current) {
      return;
    }
    void persistActiveMessages();
    setActiveSessionId(null);
    setMessages([]);
    setSelection(selectionFromSettings(settings, profiles));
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
      setSelection(selectionFromSettings(settings, profiles));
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
    setSelection(selectionFromSettings(settings, profiles));
  };

  const runStream = async (
    session: ChatSession,
    initial: ChatStoredMessage[],
    assistantId: string,
    history: ChatMessageInput[],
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

    let content = '';
    let reasoning = '';
    const controller = new AbortController();
    abortRef.current = controller;
    sendingRef.current = true;
    setSending(true);
    try {
      const result = await ctx.ai.streamChat(
        {
          profileId: session.profileId,
          model: session.modelId,
          thinkingLevel: session.thinkingLevel,
          messages: history,
          signal: controller.signal,
        },
        {
          onContent: (delta) => {
            content += delta;
            apply({ text: content });
          },
          onReasoning: (delta) => {
            reasoning += delta;
            apply({ reasoning });
          },
        },
      );
      const target = current.find((message) => message.id === assistantId);
      apply({
        text: result.content !== '' ? result.content : content,
        reasoning:
          result.reasoning !== ''
            ? result.reasoning
            : reasoning || target?.reasoning,
        status: 'done',
        modelId: result.model ?? session.modelId,
        finishReason: result.finishReason,
        error: undefined,
      });
    } catch (error) {
      // The host error type is host-internal; our own signal is the
      // authoritative aborted-vs-error discriminator (design §7).
      const aborted = controller.signal.aborted;
      apply({
        status: aborted ? 'aborted' : 'error',
        error: aborted ? undefined : normalizeErrorMessage(error),
      });
    } finally {
      sendingRef.current = false;
      setSending(false);
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
    return current;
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

  const send = async (text: string): Promise<boolean> => {
    if (!ctx || !storage || sendingRef.current) {
      return false;
    }
    const trimmed = text.trim();
    if (!trimmed) {
      return false;
    }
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
    session = {
      ...session,
      title:
        !hasUser && session.title === DEFAULT_TITLE
          ? makeTitle(trimmed)
          : session.title,
      updatedAt: now,
    };
    setSessions(await storage.upsertSession(session));

    const userMessage: ChatStoredMessage = {
      id: createId('msg', now),
      sessionId: session.id,
      role: 'user',
      text: trimmed,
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

    const history = buildHistory(working, settings.systemPrompt);
    const final = await runStream(
      session,
      working,
      assistantMessage.id,
      history,
    );
    await storage.saveMessages(session.id, final);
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
    const userIndex = messages
      .slice(0, targetIndex)
      .map((message) => message.role)
      .lastIndexOf('user');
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
        ? {
            ...message,
            text: '',
            reasoning: undefined,
            status: 'streaming' as const,
            error: undefined,
            finishReason: undefined,
            modelId: selection.modelId,
            thinkingLevel: selection.thinkingLevel,
          }
        : message,
    );
    setMessages(reset);
    await storage.saveMessages(requestSession.id, reset);

    const history = buildHistory(
      reset.slice(0, userIndex + 1),
      settings.systemPrompt,
    );
    const final = await runStream(
      requestSession,
      reset,
      messageId,
      history,
    );
    await storage.saveMessages(requestSession.id, final);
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
    sending,
    notice,
    needsReselect,
    loadModels,
    updateSettings,
    updateSelection,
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
