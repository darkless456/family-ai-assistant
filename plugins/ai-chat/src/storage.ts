import type {
  NamespacedStorage,
  StoredAttachment,
} from '@family-ai/plugin-sdk';

import { mergeSettings, upsertSession } from './domain';
import type {
  AiChatSettings,
  ChatSession,
  ChatStoredMessage,
} from './types';

const SETTINGS_KEY = 'v1:settings';
const DRAFT_KEY = 'v1:draft';
const DRAFT_ATTACHMENTS_KEY = 'v1:draft-attachments';
const SESSION_INDEX_KEY = 'v1:sessions:index';
const SESSION_KEY_PREFIX = 'v1:sessions:';
const MESSAGES_KEY_SUFFIX = ':messages';

function messagesKey(sessionId: string): string {
  return `${SESSION_KEY_PREFIX}${sessionId}${MESSAGES_KEY_SUFFIX}`;
}

/**
 * `ctx.storage` wrapper (design §9). The host backing store throws on
 * corrupt JSON, so reads degrade to empty/defaults instead of crashing.
 */
export class AiChatStorage {
  constructor(private readonly storage: NamespacedStorage) {}

  private async safeGet<T>(key: string): Promise<T | null> {
    try {
      return await this.storage.get<T>(key);
    } catch {
      // Corrupt entry: drop it so later reads stay clean.
      await this.storage.remove(key).catch(() => undefined);
      return null;
    }
  }

  async loadSettings(): Promise<AiChatSettings> {
    const raw = await this.safeGet<Partial<AiChatSettings>>(SETTINGS_KEY);
    return mergeSettings(raw);
  }

  async saveSettings(settings: AiChatSettings): Promise<void> {
    await this.storage.set(SETTINGS_KEY, settings);
  }

  /** Unsent composer text (one global draft); '' when none is stored. */
  async loadDraftText(): Promise<string> {
    const raw = await this.safeGet<string>(DRAFT_KEY);
    return typeof raw === 'string' ? raw : '';
  }

  async saveDraftText(text: string): Promise<void> {
    if (text === '') {
      await this.storage.remove(DRAFT_KEY);
      return;
    }
    await this.storage.set(DRAFT_KEY, text);
  }

  /**
   * Unsent composer image attachments (metadata refs only; the files
   * already live in the host's private store, so refs survive restarts).
   * Malformed entries are dropped rather than crashing the composer.
   */
  async loadDraftAttachments(): Promise<StoredAttachment[]> {
    const raw = await this.safeGet<StoredAttachment[]>(
      DRAFT_ATTACHMENTS_KEY,
    );
    if (!Array.isArray(raw)) {
      return [];
    }
    return raw.filter(
      (entry) =>
        entry !== null &&
        typeof entry === 'object' &&
        typeof entry.id === 'string' &&
        typeof entry.localPath === 'string',
    );
  }

  async saveDraftAttachments(
    attachments: readonly StoredAttachment[],
  ): Promise<void> {
    if (attachments.length === 0) {
      await this.storage.remove(DRAFT_ATTACHMENTS_KEY);
      return;
    }
    await this.storage.set(DRAFT_ATTACHMENTS_KEY, [...attachments]);
  }

  async loadSessionIndex(): Promise<ChatSession[]> {
    const raw = await this.safeGet<ChatSession[]>(SESSION_INDEX_KEY);
    if (!Array.isArray(raw)) {
      return [];
    }
    // Malformed (non-object) entries are dropped so the recency sort
    // below cannot crash on corrupt-but-parseable payloads.
    const entries = raw.filter(
      (entry) => entry !== null && typeof entry === 'object',
    );
    return [...entries].sort(
      (a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt,
    );
  }

  async saveSessionIndex(sessions: readonly ChatSession[]): Promise<void> {
    await this.storage.set(SESSION_INDEX_KEY, sessions);
  }

  async upsertSession(session: ChatSession): Promise<ChatSession[]> {
    const next = upsertSession(await this.loadSessionIndex(), session);
    await this.saveSessionIndex(next);
    return next;
  }

  async loadMessages(sessionId: string): Promise<ChatStoredMessage[]> {
    const raw = await this.safeGet<ChatStoredMessage[]>(
      messagesKey(sessionId),
    );
    if (!Array.isArray(raw)) {
      return [];
    }
    // Drop non-object entries: downstream recovery/rendering reads
    // fields off every message and would crash on null/junk shapes.
    return raw.filter(
      (entry) => entry !== null && typeof entry === 'object',
    );
  }

  async saveMessages(
    sessionId: string,
    messages: readonly ChatStoredMessage[],
  ): Promise<void> {
    await this.storage.set(messagesKey(sessionId), messages);
  }

  async deleteSession(sessionId: string): Promise<ChatSession[]> {
    const remaining = (await this.loadSessionIndex()).filter(
      (session) => session.id !== sessionId,
    );
    await this.saveSessionIndex(remaining);
    await this.storage.remove(messagesKey(sessionId));
    return remaining;
  }

  /** Removes the index and every `v1:sessions:*:messages` entry. */
  async clearSessions(): Promise<void> {
    const keys = await this.storage.keys().catch(() => [] as string[]);
    const indexed = new Set(
      (await this.loadSessionIndex()).map((session) => session.id),
    );
    const toRemove = new Set<string>([SESSION_INDEX_KEY]);
    for (const key of keys) {
      if (
        key.startsWith(SESSION_KEY_PREFIX) &&
        key.endsWith(MESSAGES_KEY_SUFFIX)
      ) {
        toRemove.add(key);
      }
    }
    for (const sessionId of indexed) {
      toRemove.add(messagesKey(sessionId));
    }
    for (const key of toRemove) {
      await this.storage.remove(key).catch(() => undefined);
    }
  }
}
