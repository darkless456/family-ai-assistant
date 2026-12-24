import type { PluginManifest } from '@family-ai/plugin-sdk';
import { describe, expect, it } from 'vitest';

import { PermissionGateway } from './permissions';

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
