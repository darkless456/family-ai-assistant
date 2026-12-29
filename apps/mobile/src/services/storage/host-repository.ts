import type { GatewayProfile, ModelInfo } from '@family-ai/plugin-sdk';

import {
  FamilyMember,
  MemberRole,
  PluginState,
  SqlDatabaseAdapter,
} from './types';

interface MemberRow {
  id: string;
  name: string;
  role: string;
  created_at: number;
}

interface GatewayProfileRow {
  id: string;
  name: string;
  base_url: string;
  api_key_ref: string;
  custom_headers: string | null;
}

interface PluginStateRow {
  plugin_id: string;
  enabled: number;
  sort_order: number;
  granted_permissions: string;
}

interface GatewayModelCacheRow {
  profile_id: string;
  fetched_at: number;
  models_json: string;
}

/** Persistent per-profile model-list cache (non-sensitive; keys stay in SecureStore). */
export interface GatewayModelCacheEntry {
  fetchedAt: number;
  models: ModelInfo[];
}

const SCHEMA: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS family_members (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     role TEXT NOT NULL,
     created_at INTEGER NOT NULL
   );`,
  `CREATE TABLE IF NOT EXISTS gateway_profiles (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     base_url TEXT NOT NULL,
     api_key_ref TEXT NOT NULL,
     custom_headers TEXT
   );`,
  `CREATE TABLE IF NOT EXISTS plugin_states (
     plugin_id TEXT PRIMARY KEY,
     enabled INTEGER NOT NULL,
     sort_order INTEGER NOT NULL,
     granted_permissions TEXT NOT NULL
   );`,
  `CREATE TABLE IF NOT EXISTS gateway_model_cache (
     profile_id TEXT PRIMARY KEY,
     fetched_at INTEGER NOT NULL,
     models_json TEXT NOT NULL
   );`,
];

export function rowToFamilyMember(row: MemberRow): FamilyMember {
  return {
    id: row.id,
    name: row.name,
    role: (row.role === 'child' ? 'child' : 'adult') as MemberRole,
    createdAt: row.created_at,
  };
}

export function rowToGatewayProfile(row: GatewayProfileRow): GatewayProfile {
  let customHeaders: Record<string, string> | undefined;
  if (row.custom_headers) {
    try {
      const parsed = JSON.parse(row.custom_headers) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        customHeaders = parsed as Record<string, string>;
      }
    } catch {
      customHeaders = undefined;
    }
  }
  return {
    id: row.id,
    name: row.name,
    baseUrl: row.base_url,
    apiKeyRef: row.api_key_ref,
    ...(customHeaders ? { customHeaders } : {}),
  };
}

export function rowToGatewayModelCache(
  row: GatewayModelCacheRow,
): GatewayModelCacheEntry | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.models_json) as unknown;
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) {
    return null;
  }
  const models: ModelInfo[] = [];
  for (const entry of parsed) {
    if (entry && typeof entry === 'object') {
      const record = entry as Record<string, unknown>;
      if (typeof record.id === 'string') {
        models.push({
          id: record.id,
          ...(typeof record.ownedBy === 'string'
            ? { ownedBy: record.ownedBy }
            : {}),
          ...(typeof record.created === 'number'
            ? { created: record.created }
            : {}),
        });
      }
    }
  }
  return { fetchedAt: row.fetched_at, models };
}

export function rowToPluginState(row: PluginStateRow): PluginState {
  let grantedPermissions: string[] = [];
  try {
    const parsed = JSON.parse(row.granted_permissions) as unknown;
    if (Array.isArray(parsed)) {
      grantedPermissions = parsed.filter(
        (value): value is string => typeof value === 'string',
      );
    }
  } catch {
    grantedPermissions = [];
  }
  return {
    pluginId: row.plugin_id,
    enabled: row.enabled !== 0,
    order: row.sort_order,
    grantedPermissions,
  };
}

/**
 * Host-owned tables only. Plugin tables (prefixed by plugin) are owned
 * and migrated by each plugin, never by this repository.
 */
export class HostRepository {
  constructor(private readonly db: SqlDatabaseAdapter) {}

  async init(): Promise<void> {
    for (const statement of SCHEMA) {
      await this.db.execAsync(statement);
    }
  }

  async listMembers(): Promise<FamilyMember[]> {
    const rows = await this.db.getAllAsync<MemberRow>(
      'SELECT id, name, role, created_at FROM family_members ORDER BY created_at ASC;',
    );
    return rows.map(rowToFamilyMember);
  }

  async addMember(member: FamilyMember): Promise<void> {
    await this.db.runAsync(
      'INSERT INTO family_members (id, name, role, created_at) VALUES (?, ?, ?, ?);',
      [member.id, member.name, member.role, member.createdAt],
    );
  }

  async removeMember(id: string): Promise<void> {
    await this.db.runAsync('DELETE FROM family_members WHERE id = ?;', [id]);
  }

  async listProfiles(): Promise<GatewayProfile[]> {
    const rows = await this.db.getAllAsync<GatewayProfileRow>(
      'SELECT id, name, base_url, api_key_ref, custom_headers FROM gateway_profiles ORDER BY name ASC;',
    );
    return rows.map(rowToGatewayProfile);
  }

  async saveProfile(profile: GatewayProfile): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO gateway_profiles (id, name, base_url, api_key_ref, custom_headers)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         base_url = excluded.base_url,
         api_key_ref = excluded.api_key_ref,
         custom_headers = excluded.custom_headers;`,
      [
        profile.id,
        profile.name,
        profile.baseUrl,
        profile.apiKeyRef,
        profile.customHeaders ? JSON.stringify(profile.customHeaders) : null,
      ],
    );
  }

  async removeProfile(id: string): Promise<void> {
    await this.db.runAsync('DELETE FROM gateway_profiles WHERE id = ?;', [id]);
  }

  async getModelCache(profileId: string): Promise<GatewayModelCacheEntry | null> {
    const row = await this.db.getFirstAsync<GatewayModelCacheRow>(
      'SELECT profile_id, fetched_at, models_json FROM gateway_model_cache WHERE profile_id = ?;',
      [profileId],
    );
    return row ? rowToGatewayModelCache(row) : null;
  }

  async saveModelCache(profileId: string, entry: GatewayModelCacheEntry): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO gateway_model_cache (profile_id, fetched_at, models_json)
       VALUES (?, ?, ?)
       ON CONFLICT(profile_id) DO UPDATE SET
         fetched_at = excluded.fetched_at,
         models_json = excluded.models_json;`,
      [profileId, entry.fetchedAt, JSON.stringify(entry.models)],
    );
  }

  async removeModelCache(profileId: string): Promise<void> {
    await this.db.runAsync(
      'DELETE FROM gateway_model_cache WHERE profile_id = ?;',
      [profileId],
    );
  }

  async listPluginStates(): Promise<PluginState[]> {
    const rows = await this.db.getAllAsync<PluginStateRow>(
      'SELECT plugin_id, enabled, sort_order, granted_permissions FROM plugin_states ORDER BY sort_order ASC;',
    );
    return rows.map(rowToPluginState);
  }

  async getPluginState(pluginId: string): Promise<PluginState | null> {
    const row = await this.db.getFirstAsync<PluginStateRow>(
      'SELECT plugin_id, enabled, sort_order, granted_permissions FROM plugin_states WHERE plugin_id = ?;',
      [pluginId],
    );
    return row ? rowToPluginState(row) : null;
  }

  async savePluginState(state: PluginState): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO plugin_states (plugin_id, enabled, sort_order, granted_permissions)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(plugin_id) DO UPDATE SET
         enabled = excluded.enabled,
         sort_order = excluded.sort_order,
         granted_permissions = excluded.granted_permissions;`,
      [
        state.pluginId,
        state.enabled ? 1 : 0,
        state.order,
        JSON.stringify(state.grantedPermissions),
      ],
    );
  }
}
