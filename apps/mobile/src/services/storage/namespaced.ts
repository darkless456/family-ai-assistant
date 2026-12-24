import type { NamespacedStorage } from '@family-ai/plugin-sdk';

import { KeyValueStoreAdapter, StorageError } from './types';

/** `ai-chat` -> `ai_chat` (safe SQLite table prefix fragment). */
export function sanitizePluginId(pluginId: string): string {
  return pluginId.replace(/[^a-zA-Z0-9_]/g, '_');
}

export function tablePrefixForPlugin(pluginId: string): string {
  return `${sanitizePluginId(pluginId)}_`;
}

/**
 * NamespacedStorage backed by a shared KeyValueStoreAdapter.
 * Keys are stored as `<pluginId>.<key>` so plugins cannot collide
 * with, or read, each other's entries through this contract.
 */
export class NamespacedStorageImpl implements NamespacedStorage {
  private readonly prefix: string;

  constructor(
    private readonly root: KeyValueStoreAdapter,
    pluginId: string,
  ) {
    this.prefix = `${pluginId}.`;
  }

  async get<T>(key: string): Promise<T | null> {
    const raw = await this.root.getAsync(this.prefix + key);
    if (raw === null) {
      return null;
    }
    try {
      return JSON.parse(raw) as T;
    } catch {
      throw new StorageError(
        `Corrupt stored value for key "${key}" in namespace "${this.prefix}"`,
      );
    }
  }

  async set(key: string, value: unknown): Promise<void> {
    await this.root.setAsync(this.prefix + key, JSON.stringify(value));
  }

  async remove(key: string): Promise<void> {
    await this.root.deleteAsync(this.prefix + key);
  }

  async keys(): Promise<string[]> {
    const all = await this.root.getAllKeysAsync();
    return all
      .filter((key) => key.startsWith(this.prefix))
      .map((key) => key.slice(this.prefix.length));
  }
}
