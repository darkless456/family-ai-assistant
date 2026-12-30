import type {
  NamespacedStorage,
  StoredAttachment,
} from '@family-ai/plugin-sdk';
import { describe, expect, it } from 'vitest';

import { DEFAULT_SYSTEM_PROMPT } from './domain';
import { AiChatStorage } from './storage';
import type { ChatSession, ChatStoredMessage } from './types';

class FakeNamespacedStorage implements NamespacedStorage {
  readonly data = new Map<string, unknown>();
  readonly corrupt = new Set<string>();
  keysError = false;
  removeError = false;

  async get<T>(key: string): Promise<T | null> {
    if (this.corrupt.has(key)) {
      throw new Error(`corrupt value for ${key}`);
    }
    return (this.data.get(key) ?? null) as T | null;
  }

  async set(key: string, value: unknown): Promise<void> {
    this.data.set(key, value);
    this.corrupt.delete(key);
  }

  async remove(key: string): Promise<void> {
    if (this.removeError) {
      throw new Error(`remove failed for ${key}`);
    }
    this.data.delete(key);
    this.corrupt.delete(key);
  }

  async keys(): Promise<string[]> {
    if (this.keysError) {
      throw new Error('keys unavailable');
    }
    return [...this.data.keys()];
  }
}

function session(partial: Partial<ChatSession>): ChatSession {
  return {
    id: 's1',
    title: '标题',
    profileId: 'p1',
    modelId: 'm1',
    thinkingLevel: 'low',
    createdAt: 1,
    updatedAt: 2,
    ...partial,
  };
}

function message(partial: Partial<ChatStoredMessage>): ChatStoredMessage {
  return {
    id: 'm1',
    sessionId: 's1',
    role: 'user',
    text: '你好',
    status: 'done',
    createdAt: 1,
    ...partial,
  };
}

describe('AiChatStorage settings', () => {
  it('defaults when nothing is stored', async () => {
    const storage = new AiChatStorage(new FakeNamespacedStorage());
    const settings = await storage.loadSettings();
    expect(settings.thinkingLevel).toBe('medium');
    expect(settings.systemPrompt).toBe(DEFAULT_SYSTEM_PROMPT);
    expect(settings.profileId).toBeUndefined();
  });

  it('round-trips settings and normalizes invalid stored values', async () => {
    const fake = new FakeNamespacedStorage();
    const storage = new AiChatStorage(fake);
    await storage.saveSettings({
      profileId: 'p9',
      modelId: 'm9',
      thinkingLevel: 'high',
      systemPrompt: '',
    });
    await expect(storage.loadSettings()).resolves.toEqual({
      profileId: 'p9',
      modelId: 'm9',
      thinkingLevel: 'high',
      systemPrompt: '',
    });

    fake.data.set('v1:settings', {
      thinkingLevel: 'xhigh',
      profileId: '   ',
    });
    const merged = await storage.loadSettings();
    expect(merged.thinkingLevel).toBe('medium');
    expect(merged.profileId).toBeUndefined();
  });

  it('degrades corrupt settings to defaults and drops the entry', async () => {
    const fake = new FakeNamespacedStorage();
    fake.corrupt.add('v1:settings');
    const storage = new AiChatStorage(fake);

    const settings = await storage.loadSettings();
    expect(settings.thinkingLevel).toBe('medium');
    expect(fake.corrupt.has('v1:settings')).toBe(false);
  });
});

describe('AiChatStorage draft text', () => {
  it('defaults to empty and round-trips non-empty text', async () => {
    const storage = new AiChatStorage(new FakeNamespacedStorage());
    await expect(storage.loadDraftText()).resolves.toBe('');
    await storage.saveDraftText('未发送的草稿');
    await expect(storage.loadDraftText()).resolves.toBe('未发送的草稿');
  });

  it('saving empty text removes the stored draft', async () => {
    const fake = new FakeNamespacedStorage();
    const storage = new AiChatStorage(fake);
    await storage.saveDraftText('x');
    await storage.saveDraftText('');
    expect(fake.data.has('v1:draft')).toBe(false);
    await expect(storage.loadDraftText()).resolves.toBe('');
  });

  it('non-string and corrupt stored drafts load as empty', async () => {
    const fake = new FakeNamespacedStorage();
    const storage = new AiChatStorage(fake);
    fake.data.set('v1:draft', 42);
    await expect(storage.loadDraftText()).resolves.toBe('');
    fake.corrupt.add('v1:draft');
    await expect(storage.loadDraftText()).resolves.toBe('');
    expect(fake.data.has('v1:draft')).toBe(false);
  });
});

function attachment(partial?: Partial<StoredAttachment>): StoredAttachment {
  return {
    id: 'att-1',
    kind: 'image',
    mime: 'image/jpeg',
    size: 10,
    localPath: '/attachments/image/a.jpg',
    hash: 'h1',
    createdAt: 1,
    ...partial,
  };
}

describe('AiChatStorage draft attachments', () => {
  it('defaults to empty and round-trips attachments', async () => {
    const storage = new AiChatStorage(new FakeNamespacedStorage());
    await expect(storage.loadDraftAttachments()).resolves.toEqual([]);
    const refs = [attachment()];
    await storage.saveDraftAttachments(refs);
    await expect(storage.loadDraftAttachments()).resolves.toEqual(refs);
  });

  it('saving an empty list removes the stored draft', async () => {
    const fake = new FakeNamespacedStorage();
    const storage = new AiChatStorage(fake);
    await storage.saveDraftAttachments([attachment()]);
    await storage.saveDraftAttachments([]);
    expect(fake.data.has('v1:draft-attachments')).toBe(false);
  });

  it('drops malformed entries, non-array values and corrupt payloads', async () => {
    const fake = new FakeNamespacedStorage();
    const storage = new AiChatStorage(fake);
    const good = attachment();
    fake.data.set('v1:draft-attachments', [
      good,
      null,
      'junk',
      { id: 7, localPath: '/x' },
      { id: 'no-path' },
      { localPath: '/no-id' },
    ]);
    await expect(storage.loadDraftAttachments()).resolves.toEqual([good]);

    fake.data.set('v1:draft-attachments', { nope: true });
    await expect(storage.loadDraftAttachments()).resolves.toEqual([]);

    fake.corrupt.add('v1:draft-attachments');
    await expect(storage.loadDraftAttachments()).resolves.toEqual([]);
    expect(fake.data.has('v1:draft-attachments')).toBe(false);
  });
});

describe('AiChatStorage sessions', () => {
  it('loads an empty index and sorts by recency', async () => {
    const fake = new FakeNamespacedStorage();
    const storage = new AiChatStorage(fake);
    await expect(storage.loadSessionIndex()).resolves.toEqual([]);

    fake.data.set('v1:sessions:index', [
      session({ id: 'old', updatedAt: 1, createdAt: 5 }),
      session({ id: 'new-a', updatedAt: 10, createdAt: 1 }),
      session({ id: 'new-b', updatedAt: 10, createdAt: 3 }),
    ]);
    expect((await storage.loadSessionIndex()).map((s) => s.id)).toEqual([
      'new-b',
      'new-a',
      'old',
    ]);
  });

  it('treats non-array and corrupt indexes as empty', async () => {
    const fake = new FakeNamespacedStorage();
    const storage = new AiChatStorage(fake);
    fake.data.set('v1:sessions:index', { nope: true });
    await expect(storage.loadSessionIndex()).resolves.toEqual([]);

    fake.corrupt.add('v1:sessions:index');
    await expect(storage.loadSessionIndex()).resolves.toEqual([]);
    expect(fake.data.has('v1:sessions:index')).toBe(false);
  });

  it('upserts, replacing the same id without duplicating', async () => {
    const storage = new AiChatStorage(new FakeNamespacedStorage());
    await storage.upsertSession(session({ id: 'a', updatedAt: 1 }));
    const next = await storage.upsertSession(
      session({ id: 'a', title: '改名', updatedAt: 5 }),
    );
    await storage.upsertSession(session({ id: 'b', updatedAt: 3 }));

    const loaded = await storage.loadSessionIndex();
    expect(next.map((s) => s.id)).toEqual(['a']);
    expect(loaded.map((s) => s.id)).toEqual(['a', 'b']);
    expect(loaded[0]?.title).toBe('改名');
  });

  it('deleteSession removes index entry and stored messages', async () => {
    const storage = new AiChatStorage(new FakeNamespacedStorage());
    await storage.upsertSession(session({ id: 'a' }));
    await storage.upsertSession(session({ id: 'b' }));
    await storage.saveMessages('a', [message({ sessionId: 'a' })]);
    await storage.saveMessages('b', [message({ sessionId: 'b' })]);

    const remaining = await storage.deleteSession('a');

    expect(remaining.map((s) => s.id)).toEqual(['b']);
    await expect(storage.loadMessages('a')).resolves.toEqual([]);
    await expect(storage.loadMessages('b')).resolves.toHaveLength(1);
  });

  it('deleting a missing session is a no-op for the index', async () => {
    const storage = new AiChatStorage(new FakeNamespacedStorage());
    await storage.upsertSession(session({ id: 'a' }));
    const remaining = await storage.deleteSession('missing');
    expect(remaining.map((s) => s.id)).toEqual(['a']);
  });

  it('deleteSession still removes messages when the index is corrupt', async () => {
    const fake = new FakeNamespacedStorage();
    const storage = new AiChatStorage(fake);
    await storage.saveMessages('a', [message({})]);
    fake.corrupt.add('v1:sessions:index');

    await expect(storage.deleteSession('a')).resolves.toEqual([]);
    expect(fake.data.has('v1:sessions:a:messages')).toBe(false);
  });
});

describe('AiChatStorage messages', () => {
  it('round-trips messages per session', async () => {
    const storage = new AiChatStorage(new FakeNamespacedStorage());
    await expect(storage.loadMessages('missing')).resolves.toEqual([]);
    const messages = [message({ id: '1' }), message({ id: '2', role: 'assistant' })];
    await storage.saveMessages('s1', messages);
    await expect(storage.loadMessages('s1')).resolves.toEqual(messages);
    await expect(storage.loadMessages('s2')).resolves.toEqual([]);
  });

  it('treats non-array and corrupt message stores as empty', async () => {
    const fake = new FakeNamespacedStorage();
    const storage = new AiChatStorage(fake);
    fake.data.set('v1:sessions:s1:messages', 'oops');
    await expect(storage.loadMessages('s1')).resolves.toEqual([]);

    fake.corrupt.add('v1:sessions:s1:messages');
    await expect(storage.loadMessages('s1')).resolves.toEqual([]);
    expect(fake.data.has('v1:sessions:s1:messages')).toBe(false);
  });
});

describe('AiChatStorage.clearSessions', () => {
  it('removes the index and every session message key, keeping settings', async () => {
    const fake = new FakeNamespacedStorage();
    const storage = new AiChatStorage(fake);
    await storage.saveSettings({
      thinkingLevel: 'low',
      profileId: 'p1',
    });
    await storage.upsertSession(session({ id: 'a' }));
    await storage.saveMessages('a', [message({})]);
    // Orphaned messages (not in the index) must also go.
    fake.data.set('v1:sessions:orphan:messages', [message({})]);

    await storage.clearSessions();

    await expect(storage.loadSessionIndex()).resolves.toEqual([]);
    await expect(storage.loadMessages('a')).resolves.toEqual([]);
    expect(fake.data.has('v1:sessions:orphan:messages')).toBe(false);
    expect(fake.data.has('v1:settings')).toBe(true);
  });

  it('still clears indexed sessions when key listing fails', async () => {
    const fake = new FakeNamespacedStorage();
    const storage = new AiChatStorage(fake);
    await storage.upsertSession(session({ id: 'a' }));
    await storage.saveMessages('a', [message({})]);
    fake.keysError = true;

    await storage.clearSessions();

    expect(fake.data.has('v1:sessions:index')).toBe(false);
    expect(fake.data.has('v1:sessions:a:messages')).toBe(false);
  });
});

describe('AiChatStorage corrupt-shape hardening', () => {
  it('safeGet swallows a failing cleanup remove and still returns defaults', async () => {
    const fake = new FakeNamespacedStorage();
    fake.corrupt.add('v1:settings');
    fake.removeError = true;
    const storage = new AiChatStorage(fake);

    const settings = await storage.loadSettings();
    expect(settings.thinkingLevel).toBe('medium');
  });

  it('loadSessionIndex drops non-object entries instead of crashing the sort', async () => {
    const fake = new FakeNamespacedStorage();
    fake.data.set('v1:sessions:index', [
      null,
      'junk',
      42,
      session({ id: 'ok' }),
    ]);
    const storage = new AiChatStorage(fake);
    await expect(storage.loadSessionIndex()).resolves.toEqual([
      session({ id: 'ok' }),
    ]);
  });

  it('loadMessages drops non-object entries', async () => {
    const fake = new FakeNamespacedStorage();
    const good = message({ id: 'good' });
    fake.data.set('v1:sessions:s1:messages', [null, 'junk', good]);
    const storage = new AiChatStorage(fake);
    await expect(storage.loadMessages('s1')).resolves.toEqual([good]);
  });

  it('whitespace-only draft text is kept (only empty string removes)', async () => {
    const storage = new AiChatStorage(new FakeNamespacedStorage());
    await storage.saveDraftText('   ');
    await expect(storage.loadDraftText()).resolves.toBe('   ');
  });

  it('draft attachments load uncapped and unfiltered by kind', async () => {
    const fake = new FakeNamespacedStorage();
    const refs = Array.from({ length: 6 }, (_, i) =>
      attachment({ id: `a${i}`, kind: i === 0 ? 'file' : 'image' }),
    );
    const storage = new AiChatStorage(fake);
    await storage.saveDraftAttachments(refs);
    await expect(storage.loadDraftAttachments()).resolves.toEqual(refs);
    // The stored value is a copy: later mutation of the input array
    // must not leak into what was saved.
    refs.push(attachment({ id: 'late' }));
    const stored = fake.data.get('v1:draft-attachments') as unknown[];
    expect(stored).toHaveLength(6);
  });

  it('clearSessions keeps drafts and tolerates per-key remove failures', async () => {
    const fake = new FakeNamespacedStorage();
    const storage = new AiChatStorage(fake);
    await storage.saveDraftText('draft');
    await storage.saveDraftAttachments([attachment()]);
    await storage.upsertSession(session({ id: 'a' }));
    await storage.saveMessages('a', [message({})]);
    fake.data.set('v1:sessions:foo:messages:extra', [message({})]);

    await storage.clearSessions();

    await expect(storage.loadDraftText()).resolves.toBe('draft');
    await expect(storage.loadDraftAttachments()).resolves.toHaveLength(1);
    expect(fake.data.has('v1:sessions:foo:messages:extra')).toBe(true);
    expect(fake.data.has('v1:sessions:a:messages')).toBe(false);

    // A failing remove must not abort clearing the remaining keys.
    await storage.upsertSession(session({ id: 'b' }));
    await storage.saveMessages('b', [message({})]);
    fake.removeError = true;
    await expect(storage.clearSessions()).resolves.toBeUndefined();
  });
});
