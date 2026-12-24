import { KeyValueStoreAdapter, SecureStoreAdapter } from './types';

/** In-memory adapters for development, tests and Node verification. */
export class InMemoryKeyValueStore implements KeyValueStoreAdapter {
  private readonly data = new Map<string, string>();

  getAsync(key: string): Promise<string | null> {
    return Promise.resolve(this.data.get(key) ?? null);
  }

  setAsync(key: string, value: string): Promise<void> {
    this.data.set(key, value);
    return Promise.resolve();
  }

  deleteAsync(key: string): Promise<void> {
    this.data.delete(key);
    return Promise.resolve();
  }

  getAllKeysAsync(): Promise<string[]> {
    return Promise.resolve([...this.data.keys()]);
  }
}

export class InMemorySecureStore implements SecureStoreAdapter {
  private readonly data = new Map<string, string>();

  getItemAsync(key: string): Promise<string | null> {
    return Promise.resolve(this.data.get(key) ?? null);
  }

  setItemAsync(key: string, value: string): Promise<void> {
    this.data.set(key, value);
    return Promise.resolve();
  }

  deleteItemAsync(key: string): Promise<void> {
    this.data.delete(key);
    return Promise.resolve();
  }
}
