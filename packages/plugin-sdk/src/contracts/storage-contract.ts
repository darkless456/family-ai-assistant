/** Storage contract exposed to plugins (implemented by core-services). */

/** Plugin-scoped JSON storage, automatically namespaced by pluginId. */
export interface NamespacedStorage {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

/** Gateway configuration as visible to plugins. Never contains secrets. */
export interface GatewayProfile {
  id: string;
  name: string;
  baseUrl: string;
  /** Key name under which the API key is stored in SecureStore. */
  apiKeyRef: string;
  customHeaders?: Record<string, string>;
}
