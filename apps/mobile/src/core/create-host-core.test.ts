import type {
  FamilyPlugin,
  Permission,
  PluginManifest,
} from '@family-ai/plugin-sdk';
import { describe, expect, it, vi } from 'vitest';

import { InMemoryAttachmentStore } from '../services/files/file-service';
import type { NotifyAdapter } from '../services/notify/types';
import {
  InMemoryKeyValueStore,
  InMemorySecureStore,
} from '../services/storage/in-memory';
import type { SqlDatabaseAdapter, SqlParams } from '../services/storage/types';
import { createHostCore } from './create-host-core';
import type { HostCore } from './create-host-core';
import { PluginNotFoundError } from './registry';

/**
 * Minimal in-memory SQL fake understanding exactly the host repository's
 * tables/statements, so gateway persistence is exercised end to end.
 */
class FakeSqlDb implements SqlDatabaseAdapter {
  private readonly members = new Map<string, Record<string, unknown>>();
  private readonly profiles = new Map<string, Record<string, unknown>>();
  private readonly pluginStates = new Map<string, Record<string, unknown>>();

  async execAsync(): Promise<void> {
    return undefined;
  }

  async runAsync(source: string, params?: SqlParams) {
    const args = (params ?? []) as readonly unknown[];
    if (source.includes('INSERT INTO family_members')) {
      const [id, name, role, createdAt] = args;
      this.members.set(String(id), {
        id, name, role, created_at: createdAt,
      });
    } else if (source.includes('DELETE FROM family_members')) {
      this.members.delete(String(args[0]));
    } else if (source.includes('INSERT INTO gateway_profiles')) {
      const [id, name, baseUrl, apiKeyRef, customHeaders] = args;
      this.profiles.set(String(id), {
        id, name, base_url: baseUrl, api_key_ref: apiKeyRef,
        custom_headers: customHeaders,
      });
    } else if (source.includes('DELETE FROM gateway_profiles')) {
      this.profiles.delete(String(args[0]));
    } else if (source.includes('INSERT INTO plugin_states')) {
      const [pluginId, enabled, order, granted] = args;
      this.pluginStates.set(String(pluginId), {
        plugin_id: pluginId,
        enabled,
        sort_order: order,
        granted_permissions: granted,
      });
    }
    return { changes: 1, lastInsertRowId: 1 };
  }

  async getFirstAsync<T>(source: string, params?: SqlParams): Promise<T | null> {
    if (source.includes('FROM plugin_states')) {
      const firstArg = Array.isArray(params) ? params[0] : undefined;
      const row = this.pluginStates.get(String(firstArg));
      return (row ?? null) as T | null;
    }
    return null;
  }

  async getAllAsync<T>(source: string): Promise<T[]> {
    if (source.includes('FROM family_members')) {
      return [...this.members.values()].sort(
        (a, b) => Number(a.created_at) - Number(b.created_at),
      ) as T[];
    }
    if (source.includes('FROM gateway_profiles')) {
      return [...this.profiles.values()] as T[];
    }
    if (source.includes('FROM plugin_states')) {
      return [...this.pluginStates.values()].sort(
        (a, b) => Number(a.sort_order) - Number(b.sort_order),
      ) as T[];
    }
    return [];
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function makePlugin(
  id: string,
  opts: {
    permissions?: Permission[];
    backgroundJob?: FamilyPlugin['manifest']['slots']['backgroundJob'];
    init?: FamilyPlugin['init'];
    dispose?: FamilyPlugin['dispose'];
  } = {},
): FamilyPlugin {
  const manifest: PluginManifest = {
    id,
    name: id,
    version: '0.1.0',
    sdkRange: '>=0.1.0 <1.0.0',
    permissions: opts.permissions ?? [],
    slots: { ...(opts.backgroundJob ? { backgroundJob: opts.backgroundJob } : {}) },
  };
  return {
    manifest,
    ...(opts.init ? { init: opts.init } : {}),
    ...(opts.dispose ? { dispose: opts.dispose } : {}),
  };
}

async function makeHostCore(): Promise<{
  core: HostCore;
  db: FakeSqlDb;
  notifyAdapter: NotifyAdapter;
}> {
  const db = new FakeSqlDb();
  const notifyAdapter: NotifyAdapter = {
    requestPermission: vi.fn(async () => 'granted' as const),
    schedule: vi.fn(async () => undefined),
    cancel: vi.fn(async () => undefined),
  };
  const core = await createHostCore({
    db,
    keyValue: new InMemoryKeyValueStore(),
    secureStore: new InMemorySecureStore(),
    fileService: {
      hasher: { hashFile: async (uri) => `hash:${uri}` },
      storer: {
        storeFile: async (uri, kind) => ({
          localPath: `/stored/${kind}/${uri}`,
          uri,
        }),
      },
      store: new InMemoryAttachmentStore(),
    },
    notifyAdapter,
  });
  return { core, db, notifyAdapter };
}

describe('createHostCore plugin lifecycle', () => {
  it('registerPlugin wires the registry and permission gateway', async () => {
    const { core } = await makeHostCore();
    core.registerPlugin(makePlugin('alpha', { permissions: ['ai.use'] }));

    expect(core.registry.getPlugin('alpha').manifest.id).toBe('alpha');
    expect(core.gateway.getState('alpha')).toMatchObject({
      pluginId: 'alpha',
      enabled: false,
      grantedPermissions: [],
    });

    // Registration flushes state (fire-and-forget) into the host repository.
    await tick();
    await expect(
      core.services.hostRepository.getPluginState('alpha'),
    ).resolves.toMatchObject({ pluginId: 'alpha', order: 0 });
  });

  it('enable refuses plugins missing manifest permissions and skips init', async () => {
    const { core } = await makeHostCore();
    const init = vi.fn();
    core.registerPlugin(
      makePlugin('alpha', { permissions: ['ai.use', 'files.read'], init }),
    );
    await core.grantPermissions('alpha', ['ai.use']);

    await expect(core.enablePlugin('alpha')).rejects.toThrow(/files\.read/);
    expect(init).not.toHaveBeenCalled();
    expect(core.registry.isEnabled('alpha')).toBe(false);
    expect(core.gateway.getState('alpha')?.enabled).toBe(false);
  });

  it('enable runs init with a live context after granting', async () => {
    const { core } = await makeHostCore();
    const seen: string[] = [];
    core.registerPlugin(
      makePlugin('alpha', {
        permissions: ['ai.use'],
        init: (ctx) => {
          seen.push(ctx.pluginId, String(ctx.hasPermission('ai.use')));
        },
      }),
    );
    await core.grantPermissions('alpha', ['ai.use']);

    await core.enablePlugin('alpha');

    expect(seen).toEqual(['alpha', 'true']);
    expect(core.registry.isEnabled('alpha')).toBe(true);
    expect(core.gateway.getState('alpha')?.enabled).toBe(true);
    // Enabling again is a no-op (registry guards double-init).
    await core.enablePlugin('alpha');
    expect(seen).toEqual(['alpha', 'true']);
  });

  it('disable runs dispose and tears down events, intents and jobs', async () => {
    const { core } = await makeHostCore();
    const onTick = vi.fn();
    const onIntent = vi.fn();
    const dispose = vi.fn();
    const jobHandler = vi.fn();
    core.registerPlugin(
      makePlugin('alpha', {
        permissions: ['ai.use', 'notify.schedule'],
        backgroundJob: { id: 'poll', intervalMs: 1000, handler: jobHandler },
        init: (ctx) => {
          ctx.events.on('tick', onTick);
          ctx.intents.on('reminder.create', onIntent);
        },
        dispose,
      }),
    );
    await core.grantPermissions('alpha', ['ai.use', 'notify.schedule']);
    await core.enablePlugin('alpha');

    expect(
      core.services.scheduler.listJobs().map((j) => j.id),
    ).toEqual(['alpha:poll']);
    await core.services.scheduler.runJobNow('alpha:poll');
    expect(jobHandler).toHaveBeenCalledTimes(1);

    await core.disablePlugin('alpha');

    expect(dispose).toHaveBeenCalledTimes(1);
    expect(core.registry.isEnabled('alpha')).toBe(false);
    expect(core.gateway.getState('alpha')?.enabled).toBe(false);
    expect(core.services.scheduler.listJobs()).toEqual([]);
    expect(core.intentRouter.hasHandler('reminder.create')).toBe(false);
    expect(core.eventBus.listenerCount('alpha:tick')).toBe(0);
    onTick.mockClear();
    core.eventBus.emit('alpha:tick');
    expect(onTick).not.toHaveBeenCalled();
  });

  it('enabling a plugin with a background job twice is a no-op', async () => {
    const { core } = await makeHostCore();
    const init = vi.fn();
    core.registerPlugin(
      makePlugin('alpha', {
        permissions: ['ai.use'],
        backgroundJob: { id: 'poll', intervalMs: 1000, handler: vi.fn() },
        init,
      }),
    );
    await core.grantPermissions('alpha', ['ai.use']);

    await core.enablePlugin('alpha');
    // Regression: the second enable used to re-register the job and
    // throw DuplicateJobError (registry no-ops, host core did not).
    await expect(core.enablePlugin('alpha')).resolves.toBeUndefined();

    expect(init).toHaveBeenCalledTimes(1);
    expect(core.services.scheduler.listJobs().map((j) => j.id)).toEqual([
      'alpha:poll',
    ]);
    expect(core.registry.isEnabled('alpha')).toBe(true);
    expect(core.gateway.getState('alpha')?.enabled).toBe(true);
  });

  it('a throwing dispose still clears the gateway enabled flag', async () => {
    const { core } = await makeHostCore();
    core.registerPlugin(
      makePlugin('alpha', {
        permissions: ['ai.use'],
        init: () => undefined,
        dispose: () => {
          throw new Error('dispose boom');
        },
      }),
    );
    await core.grantPermissions('alpha', ['ai.use']);
    await core.enablePlugin('alpha');

    await expect(core.disablePlugin('alpha')).rejects.toThrow('dispose boom');
    // Regression: the gateway flag used to stay true after this throw.
    expect(core.registry.isEnabled('alpha')).toBe(false);
    expect(core.gateway.getState('alpha')?.enabled).toBe(false);
  });

  it('a failing init disposes the half-built context and stays disabled', async () => {
    const { core } = await makeHostCore();
    core.registerPlugin(
      makePlugin('alpha', {
        permissions: [],
        init: (ctx) => {
          ctx.intents.on('ai.ask', () => undefined);
          throw new Error('init boom');
        },
      }),
    );

    await expect(core.enablePlugin('alpha')).rejects.toThrow('init boom');
    expect(core.registry.isEnabled('alpha')).toBe(false);
    expect(core.intentRouter.hasHandler('ai.ask')).toBe(false);
  });

  it('enable/disable of unknown plugins surface sensibly', async () => {
    const { core } = await makeHostCore();
    await expect(core.enablePlugin('nope')).rejects.toThrow(PluginNotFoundError);
    // Disabling an unknown plugin is a harmless no-op at the registry layer,
    // but the gateway has no state for it either way.
    await expect(core.disablePlugin('nope')).rejects.toThrow(
      /Unknown plugin/,
    );
  });
});

describe('createHostCore cross-plugin behavior', () => {
  it('routes intents between plugins with permission enforcement', async () => {
    const { core } = await makeHostCore();
    const received: Array<{ payload: unknown; source: string }> = [];
    core.registerPlugin(
      makePlugin('reminders', {
        permissions: ['notify.schedule'],
        init: (ctx) => {
          ctx.intents.on('reminder.create', (payload, source) => {
            received.push({ payload, source });
          });
        },
      }),
    );
    core.registerPlugin(
      makePlugin('ai-chat', { permissions: ['notify.schedule'] }),
    );
    core.registerPlugin(makePlugin('rogue', { permissions: [] }));

    await core.grantPermissions('reminders', ['notify.schedule']);
    await core.grantPermissions('ai-chat', ['notify.schedule']);
    await core.enablePlugin('reminders');

    const aiCtx = core.createContext(
      core.registry.getPlugin('ai-chat').manifest,
    );
    await expect(
      aiCtx.intents.emit('reminder.create', { title: '买菜' }),
    ).resolves.toEqual({ handled: true, intent: 'reminder.create' });
    expect(received).toEqual([
      { payload: { title: '买菜' }, source: 'ai-chat' },
    ]);

    const rogueCtx = core.createContext(
      core.registry.getPlugin('rogue').manifest,
    );
    await expect(
      rogueCtx.intents.emit('reminder.create', { title: '偷偷' }),
    ).rejects.toThrow(/notify\.schedule/);
    expect(received).toHaveLength(1);
  });

  it('isolates plugin storage namespaces', async () => {
    const { core } = await makeHostCore();
    core.registerPlugin(makePlugin('alpha'));
    core.registerPlugin(makePlugin('beta'));
    const a = core.createContext(core.registry.getPlugin('alpha').manifest);
    const b = core.createContext(core.registry.getPlugin('beta').manifest);

    await a.storage.set('token', 'alpha-token');
    await expect(b.storage.get('token')).resolves.toBeNull();
    await expect(a.storage.get('token')).resolves.toBe('alpha-token');
  });

  it('grant/revoke persist through the gateway store', async () => {
    const { core } = await makeHostCore();
    core.registerPlugin(makePlugin('alpha', { permissions: ['ai.use'] }));

    await core.grantPermissions('alpha', ['ai.use']);
    await expect(
      core.services.hostRepository.getPluginState('alpha'),
    ).resolves.toMatchObject({ grantedPermissions: ['ai.use'] });

    await core.revokePermissions('alpha', ['ai.use']);
    expect(core.gateway.has('alpha', 'ai.use')).toBe(false);
    await expect(
      core.services.hostRepository.getPluginState('alpha'),
    ).resolves.toMatchObject({ grantedPermissions: [] });
  });

  it('schedules notifications only for the owning plugin through ctx', async () => {
    const { core, notifyAdapter } = await makeHostCore();
    core.registerPlugin(
      makePlugin('alpha', { permissions: ['notify.schedule'] }),
    );
    core.registerPlugin(makePlugin('beta', { permissions: ['notify.schedule'] }));
    await core.grantPermissions('alpha', ['notify.schedule']);
    await core.grantPermissions('beta', ['notify.schedule']);
    const a = core.createContext(core.registry.getPlugin('alpha').manifest);
    const b = core.createContext(core.registry.getPlugin('beta').manifest);

    const id = await a.notify.schedule({ title: '提醒' });
    await expect(b.notify.cancel(id)).rejects.toThrow(/does not own/);
    await a.notify.cancel(id);
    expect(vi.mocked(notifyAdapter.cancel)).toHaveBeenCalledWith(id);
  });
});
