import { describe, expect, it } from 'vitest';

import { InMemoryKeyValueStore, InMemorySecureStore } from './in-memory';
import {
  NamespacedStorageImpl,
  sanitizePluginId,
  tablePrefixForPlugin,
} from './namespaced';
import { StorageError, generateId } from './types';

describe('sanitizePluginId / tablePrefixForPlugin', () => {
  it('replaces unsafe characters with underscores', () => {
    expect(sanitizePluginId('ai-chat')).toBe('ai_chat');
    expect(sanitizePluginId('a.b/c d:e')).toBe('a_b_c_d_e');
    expect(sanitizePluginId('keep_OK123')).toBe('keep_OK123');
    expect(sanitizePluginId('')).toBe('');
  });

  it('derives the SQLite table prefix', () => {
    expect(tablePrefixForPlugin('ai-chat')).toBe('ai_chat_');
    expect(tablePrefixForPlugin('shop')).toBe('shop_');
  });
});

describe('InMemoryKeyValueStore', () => {
  it('round-trips, overwrites, deletes and lists keys', async () => {
    const store = new InMemoryKeyValueStore();
    expect(await store.getAsync('missing')).toBeNull();

    await store.setAsync('a', '1');
    await store.setAsync('b', '2');
    await store.setAsync('a', '3');
    expect(await store.getAsync('a')).toBe('3');
    expect((await store.getAllKeysAsync()).sort()).toEqual(['a', 'b']);

    await store.deleteAsync('a');
    await store.deleteAsync('a');
    expect(await store.getAsync('a')).toBeNull();
    expect(await store.getAllKeysAsync()).toEqual(['b']);
  });
});

describe('InMemorySecureStore', () => {
  it('round-trips and deletes secrets', async () => {
    const store = new InMemorySecureStore();
    expect(await store.getItemAsync('k')).toBeNull();
    await store.setItemAsync('k', 'secret');
    expect(await store.getItemAsync('k')).toBe('secret');
    await store.deleteItemAsync('k');
    expect(await store.getItemAsync('k')).toBeNull();
  });
});

describe('NamespacedStorageImpl', () => {
  it('stores JSON values under plugin-prefixed keys', async () => {
    const root = new InMemoryKeyValueStore();
    const storage = new NamespacedStorageImpl(root, 'ai-chat');

    expect(await storage.get('missing')).toBeNull();
    await storage.set('settings', { model: 'gpt-x', n: 2 });
    expect(await root.getAsync('ai-chat.settings')).toBe(
      JSON.stringify({ model: 'gpt-x', n: 2 }),
    );
    await expect(storage.get('settings')).resolves.toEqual({
      model: 'gpt-x',
      n: 2,
    });

    await storage.set('settings', [1, 2]);
    await expect(storage.get<number[]>('settings')).resolves.toEqual([1, 2]);

    await storage.remove('settings');
    expect(await storage.get('settings')).toBeNull();
    await expect(storage.remove('settings')).resolves.toBeUndefined();
  });

  it('isolates namespaces sharing one backing store', async () => {
    const root = new InMemoryKeyValueStore();
    const alpha = new NamespacedStorageImpl(root, 'alpha');
    const beta = new NamespacedStorageImpl(root, 'beta');
    await alpha.set('shared-key', 'alpha-value');
    await beta.set('shared-key', 'beta-value');
    await alpha.set('only-alpha', 1);

    await expect(alpha.get('shared-key')).resolves.toBe('alpha-value');
    await expect(beta.get('shared-key')).resolves.toBe('beta-value');
    await expect(beta.get('only-alpha')).resolves.toBeNull();
    await expect(alpha.keys()).resolves.toEqual(
      expect.arrayContaining(['shared-key', 'only-alpha']),
    );
    await expect(beta.keys()).resolves.toEqual(['shared-key']);

    await alpha.remove('shared-key');
    await expect(beta.get('shared-key')).resolves.toBe('beta-value');
  });

  it('does not confuse similar plugin ids (ai vs ai-chat)', async () => {
    const root = new InMemoryKeyValueStore();
    const ai = new NamespacedStorageImpl(root, 'ai');
    const aiChat = new NamespacedStorageImpl(root, 'ai-chat');
    await aiChat.set('k', 'chat');

    await expect(ai.get('k')).resolves.toBeNull();
    await expect(ai.keys()).resolves.toEqual([]);
    await expect(aiChat.keys()).resolves.toEqual(['k']);
  });

  it('throws StorageError naming the key when a stored value is corrupt', async () => {
    const root = new InMemoryKeyValueStore();
    await root.setAsync('ai-chat.broken', 'not-json{');
    const storage = new NamespacedStorageImpl(root, 'ai-chat');

    const error = await storage.get('broken').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(StorageError);
    expect((error as Error).message).toContain('broken');
    expect((error as Error).message).toContain('ai-chat.');
  });
});

describe('generateId', () => {
  it('prefixes ids and keeps them unique', () => {
    expect(generateId()).toMatch(/^id_/);
    expect(generateId('gw')).toMatch(/^gw_/);
    const ids = new Set(Array.from({ length: 500 }, () => generateId('att')));
    expect(ids.size).toBe(500);
  });
});
