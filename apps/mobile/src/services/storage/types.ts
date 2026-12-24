/**
 * Storage contracts. Concrete platform bindings (expo-sqlite /
 * react-native-mmkv / expo-secure-store) are injected adapters; the host
 * repository and services only depend on these interfaces.
 */

export type SqlValue = string | number | null;
export type SqlParams = readonly SqlValue[] | Record<string, SqlValue>;

export interface SqlRunResult {
  changes: number;
  lastInsertRowId: number;
}

/** Minimal subset of expo-sqlite's SQLiteDatabase used by the host. */
export interface SqlDatabaseAdapter {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, params?: SqlParams): Promise<SqlRunResult>;
  getFirstAsync<T>(source: string, params?: SqlParams): Promise<T | null>;
  getAllAsync<T>(source: string, params?: SqlParams): Promise<T[]>;
}

/** Async key-value store (MMKV-shaped; values are strings). */
export interface KeyValueStoreAdapter {
  getAsync(key: string): Promise<string | null>;
  setAsync(key: string, value: string): Promise<void>;
  deleteAsync(key: string): Promise<void>;
  getAllKeysAsync(): Promise<string[]>;
}

/** Secure key store for secrets such as gateway API keys. */
export interface SecureStoreAdapter {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export type MemberRole = 'adult' | 'child';

export interface FamilyMember {
  id: string;
  name: string;
  role: MemberRole;
  createdAt: number;
}

export interface PluginState {
  pluginId: string;
  enabled: boolean;
  order: number;
  grantedPermissions: string[];
}

export class StorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StorageError';
  }
}

let fallbackCounter = 0;

export function generateId(prefix = 'id'): string {
  const randomUUID = (globalThis as { crypto?: Crypto }).crypto?.randomUUID;
  if (typeof randomUUID === 'function') {
    return `${prefix}_${randomUUID.call(globalThis.crypto)}`;
  }
  fallbackCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${fallbackCounter.toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 10)}`;
}
