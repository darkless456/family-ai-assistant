import { describe, expect, it } from 'vitest';

import {
  HostRepository,
  rowToFamilyMember,
  rowToGatewayModelCache,
  rowToGatewayProfile,
  rowToPluginState,
} from './host-repository';
import type { SqlDatabaseAdapter, SqlParams } from './types';

interface RunCall {
  source: string;
  params?: SqlParams;
}

class FakeDb implements SqlDatabaseAdapter {
  readonly execCalls: string[] = [];
  readonly runCalls: RunCall[] = [];
  readonly getAllCalls: RunCall[] = [];
  readonly getFirstCalls: RunCall[] = [];
  allResults: unknown[][] = [];
  firstResult: unknown = null;

  async execAsync(source: string): Promise<void> {
    this.execCalls.push(source);
  }

  async runAsync(source: string, params?: SqlParams) {
    this.runCalls.push({ source, params });
    return { changes: 1, lastInsertRowId: 1 };
  }

  async getFirstAsync<T>(source: string, params?: SqlParams): Promise<T | null> {
    this.getFirstCalls.push({ source, params });
    return this.firstResult as T | null;
  }

  async getAllAsync<T>(source: string, params?: SqlParams): Promise<T[]> {
    this.getAllCalls.push({ source, params });
    return (this.allResults.shift() ?? []) as T[];
  }
}

describe('row mappers', () => {
  it('maps family members, coercing unknown roles to adult', () => {
    expect(
      rowToFamilyMember({ id: 'm1', name: '小明', role: 'child', created_at: 7 }),
    ).toEqual({ id: 'm1', name: '小明', role: 'child', createdAt: 7 });
    expect(
      rowToFamilyMember({ id: 'm2', name: '妈妈', role: 'parent', created_at: 8 }),
    ).toEqual({ id: 'm2', name: '妈妈', role: 'adult', createdAt: 8 });
  });

  it('maps gateway profiles and only keeps object custom headers', () => {
    const base = { id: 'g1', name: 'GW', base_url: 'https://x.example', api_key_ref: 'k1' };
    expect(rowToGatewayProfile({ ...base, custom_headers: null })).toEqual({
      id: 'g1',
      name: 'GW',
      baseUrl: 'https://x.example',
      apiKeyRef: 'k1',
    });
    expect(
      rowToGatewayProfile({ ...base, custom_headers: '{"X-Org":"acme"}' }),
    ).toMatchObject({ customHeaders: { 'X-Org': 'acme' } });
    // Corrupt JSON and non-object JSON both degrade to "no headers".
    expect(
      rowToGatewayProfile({ ...base, custom_headers: 'oops{' }),
    ).not.toHaveProperty('customHeaders');
    expect(
      rowToGatewayProfile({ ...base, custom_headers: '["a"]' }),
    ).not.toHaveProperty('customHeaders');
    expect(
      rowToGatewayProfile({ ...base, custom_headers: '' }),
    ).not.toHaveProperty('customHeaders');
  });

  it('maps model caches, tolerating corrupt payloads', () => {
    expect(
      rowToGatewayModelCache({
        profile_id: 'g1',
        fetched_at: 42,
        models_json: JSON.stringify([
          { id: 'model-a', ownedBy: 'vendor-a', created: 7 },
          { id: 'model-b' },
          { notAnId: true },
        ]),
      }),
    ).toEqual({
      fetchedAt: 42,
      models: [
        { id: 'model-a', ownedBy: 'vendor-a', created: 7 },
        { id: 'model-b' },
      ],
    });
    expect(
      rowToGatewayModelCache({ profile_id: 'g1', fetched_at: 1, models_json: 'oops{' }),
    ).toBeNull();
    expect(
      rowToGatewayModelCache({ profile_id: 'g1', fetched_at: 1, models_json: '{"id":"m"}' }),
    ).toBeNull();
  });

  it('maps plugin states, tolerating corrupt permission lists', () => {
    expect(
      rowToPluginState({
        plugin_id: 'ai-chat',
        enabled: 1,
        sort_order: 3,
        granted_permissions: '["ai.use", 42, "files.read"]',
      }),
    ).toEqual({
      pluginId: 'ai-chat',
      enabled: true,
      order: 3,
      grantedPermissions: ['ai.use', 'files.read'],
    });
    expect(
      rowToPluginState({
        plugin_id: 'p',
        enabled: 0,
        sort_order: 0,
        granted_permissions: 'not-json',
      }),
    ).toEqual({ pluginId: 'p', enabled: false, order: 0, grantedPermissions: [] });
    expect(
      rowToPluginState({
        plugin_id: 'p',
        enabled: 2,
        sort_order: 1,
        granted_permissions: '{"ai.use":true}',
      }).enabled,
    ).toBe(true);
  });
});

describe('HostRepository', () => {
  it('creates the host tables on init', async () => {
    const db = new FakeDb();
    await new HostRepository(db).init();
    expect(db.execCalls).toHaveLength(4);
    expect(db.execCalls.join('\n')).toContain('family_members');
    expect(db.execCalls.join('\n')).toContain('gateway_profiles');
    expect(db.execCalls.join('\n')).toContain('plugin_states');
    expect(db.execCalls.join('\n')).toContain('gateway_model_cache');
    for (const sql of db.execCalls) {
      expect(sql).toContain('CREATE TABLE IF NOT EXISTS');
    }
  });

  it('round-trips family members through parameterized SQL', async () => {
    const db = new FakeDb();
    const repo = new HostRepository(db);
    db.allResults = [
      [{ id: 'm1', name: '小明', role: 'child', created_at: 10 }],
    ];
    await expect(repo.listMembers()).resolves.toEqual([
      { id: 'm1', name: '小明', role: 'child', createdAt: 10 },
    ]);

    await repo.addMember({ id: 'm2', name: '妈妈', role: 'adult', createdAt: 20 });
    expect(db.runCalls[0]?.source).toContain('INSERT INTO family_members');
    expect(db.runCalls[0]?.params).toEqual(['m2', '妈妈', 'adult', 20]);

    await repo.removeMember('m2');
    expect(db.runCalls[1]?.source).toContain('DELETE FROM family_members');
    expect(db.runCalls[1]?.params).toEqual(['m2']);
  });

  it('saves profiles with upsert semantics and serialized headers', async () => {
    const db = new FakeDb();
    const repo = new HostRepository(db);

    await repo.saveProfile({
      id: 'g1',
      name: 'GW',
      baseUrl: 'https://x.example',
      apiKeyRef: 'k1',
      customHeaders: { 'X-Org': 'acme' },
    });
    expect(db.runCalls[0]?.source).toContain('ON CONFLICT(id)');
    expect(db.runCalls[0]?.params).toEqual([
      'g1',
      'GW',
      'https://x.example',
      'k1',
      JSON.stringify({ 'X-Org': 'acme' }),
    ]);

    await repo.saveProfile({
      id: 'g2',
      name: 'GW2',
      baseUrl: 'https://y.example',
      apiKeyRef: 'k2',
    });
    expect(db.runCalls[1]?.params).toEqual([
      'g2',
      'GW2',
      'https://y.example',
      'k2',
      null,
    ]);

    db.allResults = [
      [{ id: 'g1', name: 'GW', base_url: 'https://x.example', api_key_ref: 'k1', custom_headers: null }],
    ];
    await expect(repo.listProfiles()).resolves.toEqual([
      { id: 'g1', name: 'GW', baseUrl: 'https://x.example', apiKeyRef: 'k1' },
    ]);

    await repo.removeProfile('g1');
    expect(db.runCalls[2]?.params).toEqual(['g1']);
  });

  it('persists plugin states and reads them back', async () => {
    const db = new FakeDb();
    const repo = new HostRepository(db);

    await repo.savePluginState({
      pluginId: 'ai-chat',
      enabled: true,
      order: 2,
      grantedPermissions: ['ai.use'],
    });
    expect(db.runCalls[0]?.source).toContain('ON CONFLICT(plugin_id)');
    expect(db.runCalls[0]?.params).toEqual([
      'ai-chat',
      1,
      2,
      JSON.stringify(['ai.use']),
    ]);

    await repo.savePluginState({
      pluginId: 'ai-chat',
      enabled: false,
      order: 2,
      grantedPermissions: [],
    });
    expect(db.runCalls[1]?.params).toEqual(['ai-chat', 0, 2, '[]']);

    db.firstResult = {
      plugin_id: 'ai-chat',
      enabled: 1,
      sort_order: 2,
      granted_permissions: '["ai.use"]',
    };
    await expect(repo.getPluginState('ai-chat')).resolves.toEqual({
      pluginId: 'ai-chat',
      enabled: true,
      order: 2,
      grantedPermissions: ['ai.use'],
    });
    expect(db.getFirstCalls[0]?.params).toEqual(['ai-chat']);

    db.firstResult = null;
    await expect(repo.getPluginState('missing')).resolves.toBeNull();

    db.allResults = [
      [{ plugin_id: 'ai-chat', enabled: 0, sort_order: 0, granted_permissions: '[]' }],
    ];
    await expect(repo.listPluginStates()).resolves.toEqual([
      { pluginId: 'ai-chat', enabled: false, order: 0, grantedPermissions: [] },
    ]);
  });

  it('round-trips the gateway model cache', async () => {
    const db = new FakeDb();
    const repo = new HostRepository(db);

    await repo.saveModelCache('g1', {
      fetchedAt: 99,
      models: [{ id: 'model-a', ownedBy: 'vendor-a' }],
    });
    expect(db.runCalls[0]?.source).toContain('gateway_model_cache');
    expect(db.runCalls[0]?.source).toContain('ON CONFLICT(profile_id)');
    expect(db.runCalls[0]?.params).toEqual([
      'g1',
      99,
      JSON.stringify([{ id: 'model-a', ownedBy: 'vendor-a' }]),
    ]);

    db.firstResult = {
      profile_id: 'g1',
      fetched_at: 99,
      models_json: JSON.stringify([{ id: 'model-a', ownedBy: 'vendor-a' }]),
    };
    await expect(repo.getModelCache('g1')).resolves.toEqual({
      fetchedAt: 99,
      models: [{ id: 'model-a', ownedBy: 'vendor-a' }],
    });
    expect(db.getFirstCalls[0]?.params).toEqual(['g1']);

    db.firstResult = null;
    await expect(repo.getModelCache('missing')).resolves.toBeNull();

    // Corrupt stored payloads degrade to a cache miss, not an error.
    db.firstResult = { profile_id: 'g1', fetched_at: 1, models_json: 'oops{' };
    await expect(repo.getModelCache('g1')).resolves.toBeNull();

    await repo.removeModelCache('g1');
    expect(db.runCalls[1]?.source).toContain(
      'DELETE FROM gateway_model_cache',
    );
    expect(db.runCalls[1]?.params).toEqual(['g1']);
  });
});
