import type { PluginManifest } from '@family-ai/plugin-sdk';
import { describe, expect, it, vi } from 'vitest';

import type { PluginState } from '../services';
import {
  PermissionDeniedError,
  PermissionGateway,
  SENSITIVE_PERMISSIONS,
  isSensitivePermission,
} from './permissions';

const manifest: PluginManifest = {
  id: 'ai-chat',
  name: 'AI 聊天',
  version: '0.1.0',
  sdkRange: '>=0.1.0 <1.0.0',
  permissions: ['ai.use', 'files.read'],
  slots: {},
};

describe('PermissionGateway', () => {
  it('denies everything until granted', () => {
    const gateway = new PermissionGateway();
    gateway.registerPlugin(manifest);
    expect(gateway.has('ai-chat', 'ai.use')).toBe(false);
    expect(() => gateway.assert('ai-chat', 'ai.use')).toThrow(/not.*granted/i);
  });

  it('requires every manifest permission for authorization', () => {
    const gateway = new PermissionGateway();
    gateway.registerPlugin(manifest);
    gateway.grant('ai-chat', ['ai.use']);
    expect(() => gateway.assertManifestAuthorized(manifest)).toThrow(/files\.read/);
    gateway.grant('ai-chat', ['files.read']);
    expect(() => gateway.assertManifestAuthorized(manifest)).not.toThrow();
  });

  it('supports revoke and state snapshots', () => {
    const gateway = new PermissionGateway();
    gateway.registerPlugin(manifest);
    gateway.grant('ai-chat', ['ai.use']);
    gateway.revoke('ai-chat', ['ai.use']);
    expect(gateway.has('ai-chat', 'ai.use')).toBe(false);
    expect(gateway.getGrantedPermissions('ai-chat')).toEqual([]);
    expect(gateway.listStates().map((s) => s.pluginId)).toEqual(['ai-chat']);
  });
});

describe('sensitive permissions', () => {
  it('marks the four user-consent capabilities sensitive', () => {
    expect([...SENSITIVE_PERMISSIONS].sort()).toEqual(
      ['ai.use', 'files.read', 'files.write', 'notify.schedule'].sort(),
    );
    expect(isSensitivePermission('ai.use')).toBe(true);
    expect(isSensitivePermission('shopping.manage')).toBe(false);
    expect(isSensitivePermission('backgroundJobs')).toBe(false);
  });
});

describe('PermissionGateway state management', () => {
  const other: PluginManifest = { ...manifest, id: 'shopping' };

  it('assigns increasing order once per plugin', () => {
    const gateway = new PermissionGateway();
    const first = gateway.registerPlugin(manifest);
    const second = gateway.registerPlugin(other);
    // Re-registering returns the existing state instead of burning an order.
    const again = gateway.registerPlugin(manifest);
    gateway.grant('ai-chat', ['ai.use']);
    const afterGrant = gateway.registerPlugin(manifest);

    expect(first.order).toBe(0);
    expect(second.order).toBe(1);
    expect(again.order).toBe(0);
    expect(afterGrant.grantedPermissions).toEqual(['ai.use']);
    expect(gateway.listStates().map((s) => s.pluginId)).toEqual([
      'ai-chat',
      'shopping',
    ]);
  });

  it('dedupes grants and rejects operations on unknown plugins', () => {
    const gateway = new PermissionGateway();
    gateway.registerPlugin(manifest);
    gateway.grant('ai-chat', ['ai.use', 'ai.use', 'files.read']);
    expect(gateway.getGrantedPermissions('ai-chat')).toEqual([
      'ai.use',
      'files.read',
    ]);

    expect(() => gateway.grant('nope', ['ai.use'])).toThrow(
      PermissionDeniedError,
    );
    expect(() => gateway.revoke('nope', ['ai.use'])).toThrow(
      PermissionDeniedError,
    );
    expect(() => gateway.setEnabled('nope', true)).toThrow(
      PermissionDeniedError,
    );
    expect(gateway.has('nope', 'ai.use')).toBe(false);
    expect(gateway.getState('nope')).toBeUndefined();
    expect(gateway.getGrantedPermissions('nope')).toEqual([]);
  });

  it('tracks enablement', () => {
    const gateway = new PermissionGateway();
    gateway.registerPlugin(manifest);
    expect(gateway.getState('ai-chat')?.enabled).toBe(false);
    gateway.setEnabled('ai-chat', true);
    expect(gateway.getState('ai-chat')?.enabled).toBe(true);
  });

  it('hands out clones, never live state', () => {
    const gateway = new PermissionGateway();
    gateway.registerPlugin(manifest);
    gateway.grant('ai-chat', ['ai.use']);

    const snapshot = gateway.getState('ai-chat');
    snapshot?.grantedPermissions.push('files.read');
    snapshot!.enabled = true;
    gateway.getGrantedPermissions('ai-chat').push('files.read');
    gateway.listStates()[0]?.grantedPermissions.push('files.read');

    expect(gateway.getGrantedPermissions('ai-chat')).toEqual(['ai.use']);
    expect(gateway.getState('ai-chat')?.enabled).toBe(false);
  });

  it('names every missing permission when a manifest is unauthorized', () => {
    const gateway = new PermissionGateway();
    gateway.registerPlugin(manifest);
    const error = catchError(() =>
      gateway.assertManifestAuthorized(manifest),
    ) as PermissionDeniedError;
    expect(error.missingPermissions).toEqual(['ai.use', 'files.read']);
    expect(error.pluginId).toBe('ai-chat');
  });
});

function catchError(fn: () => void): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('expected function to throw');
}

describe('PermissionGateway persistence', () => {
  function fakeStore(initial: PluginState[] = []) {
    const saved = new Map<string, PluginState>();
    for (const state of initial) {
      saved.set(state.pluginId, {
        ...state,
        grantedPermissions: [...state.grantedPermissions],
      });
    }
    return {
      saved,
      listPluginStates: vi.fn(async () => [...saved.values()]),
      savePluginState: vi.fn(async (state: PluginState) => {
        saved.set(state.pluginId, {
          ...state,
          grantedPermissions: [...state.grantedPermissions],
        });
      }),
    };
  }

  it('is a no-op without a store', async () => {
    const gateway = new PermissionGateway();
    await expect(gateway.load()).resolves.toBeUndefined();
    await expect(gateway.flush()).resolves.toBeUndefined();
  });

  it('loads persisted states and continues ordering after the maximum', async () => {
    const gateway = new PermissionGateway({
      store: fakeStore([
        { pluginId: 'old', enabled: true, order: 5, grantedPermissions: ['ai.use'] },
        { pluginId: 'ai-chat', enabled: false, order: 2, grantedPermissions: [] },
      ]),
    });
    await gateway.load();

    expect(gateway.has('old', 'ai.use')).toBe(true);
    expect(gateway.listStates().map((s) => s.pluginId)).toEqual([
      'ai-chat',
      'old',
    ]);
    const next = gateway.registerPlugin({
      ...manifest,
      id: 'brand-new',
    });
    expect(next.order).toBe(6);
  });

  it('flush persists a snapshot of every state', async () => {
    const store = fakeStore();
    const gateway = new PermissionGateway({ store });
    gateway.registerPlugin(manifest);
    gateway.grant('ai-chat', ['ai.use']);
    gateway.setEnabled('ai-chat', true);

    await gateway.flush();

    expect(store.saved.get('ai-chat')).toEqual({
      pluginId: 'ai-chat',
      enabled: true,
      order: 0,
      grantedPermissions: ['ai.use'],
    });
  });
});
