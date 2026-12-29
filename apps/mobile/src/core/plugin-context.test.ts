import type {
  AIServiceContract,
  FileServiceContract,
  NamespacedStorage,
  PluginManifest,
} from '@family-ai/plugin-sdk';
import { describe, expect, it, vi } from 'vitest';

import { EventBus } from './event-bus';
import { IntentRouter } from './intent-router';
import { PermissionGateway } from './permissions';
import { createPluginContext } from './plugin-context';
import type { PluginContextServices } from './plugin-context';

const MANIFEST: PluginManifest = {
  id: 'ai-chat',
  name: 'AI 聊天',
  version: '0.1.0',
  sdkRange: '>=0.1.0 <1.0.0',
  permissions: ['ai.use', 'files.read', 'files.write', 'notify.schedule'],
  slots: {},
};

interface Harness {
  ctx: ReturnType<typeof createPluginContext>;
  gateway: PermissionGateway;
  bus: EventBus;
  router: IntentRouter;
  ai: AIServiceContract;
  files: FileServiceContract;
  notify: PluginContextServices['notify'];
  storage: NamespacedStorage;
}

function makeContext(granted: string[]): Harness {
  const gateway = new PermissionGateway();
  gateway.registerPlugin(MANIFEST);
  if (granted.length > 0) {
    gateway.grant(MANIFEST.id, granted);
  }
  const bus = new EventBus();
  const router = new IntentRouter({
    permissions: (pluginId, permission) => gateway.has(pluginId, permission),
  });
  const ai: AIServiceContract = {
    listModels: vi.fn(async () => [{ id: 'm1' }]),
    refreshModels: vi.fn(async () => [{ id: 'm1' }]),
    streamChat: vi.fn(async () => ({ content: '', reasoning: '' })),
    testConnection: vi.fn(async () => ({ ok: true })),
    getProfiles: vi.fn(async () => []),
  };
  const files: FileServiceContract = {
    pickImages: vi.fn(async () => []),
    pickDocument: vi.fn(async () => []),
    prepareAttachment: vi.fn(async () => {
      throw new Error('not used');
    }),
    readAsDataUrl: vi.fn(async () => 'data:image/jpeg;base64,x'),
  };
  const notify: PluginContextServices['notify'] = {
    scheduleFor: vi.fn(async () => 'ntf-1'),
    cancelFor: vi.fn(async () => undefined),
    requestPermission: vi.fn(async () => 'granted' as const),
  };
  const storage: NamespacedStorage = {
    get: vi.fn(async () => null),
    set: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
    keys: vi.fn(async () => []),
  };
  const ctx = createPluginContext({
    manifest: MANIFEST,
    services: { ai, files, notify },
    gateway,
    eventBus: bus,
    intentRouter: router,
    storage,
  });
  return { ctx, gateway, bus, router, ai, files, notify, storage };
}

const ALL = ['ai.use', 'files.read', 'files.write', 'notify.schedule'];

describe('createPluginContext permission gating', () => {
  it('blocks every capability when nothing is granted', async () => {
    const { ctx, ai, files, notify } = makeContext([]);

    // Permission assertions run synchronously in the wrappers, before any
    // service promise exists, so denial surfaces as a throw, not a rejection.
    expect(() => ctx.ai.listModels()).toThrow(/ai\.use/);
    expect(() => ctx.ai.refreshModels()).toThrow(/ai\.use/);
    expect(() => ctx.ai.getProfiles()).toThrow(/ai\.use/);
    expect(() =>
      ctx.ai.streamChat({ model: 'm', messages: [] }),
    ).toThrow(/ai\.use/);
    expect(() => ctx.ai.testConnection()).toThrow(/ai\.use/);
    expect(() => ctx.files.pickImages()).toThrow(/files\.read/);
    expect(() => ctx.files.pickDocument()).toThrow(/files\.read/);
    expect(() =>
      ctx.files.prepareAttachment({ uri: 'file:///x.png' }),
    ).toThrow(/files\.write/);
    expect(() =>
      ctx.files.readAsDataUrl({
        id: 'att-1',
        kind: 'image',
        mime: 'image/png',
        size: 1,
        localPath: '/x.png',
        hash: 'h',
        createdAt: 1,
      }),
    ).toThrow(/files\.read/);
    expect(() => ctx.notify.schedule({ title: 't' })).toThrow(
      /notify\.schedule/,
    );
    expect(() => ctx.notify.cancel('n1')).toThrow(/notify\.schedule/);
    expect(() => ctx.notify.requestPermission()).toThrow(/notify\.schedule/);

    expect(ai.listModels).not.toHaveBeenCalled();
    expect(ai.refreshModels).not.toHaveBeenCalled();
    expect(files.pickImages).not.toHaveBeenCalled();
    expect(notify.scheduleFor).not.toHaveBeenCalled();
  });

  it('forwards calls to the underlying services once granted', async () => {
    const { ctx, ai, files, notify } = makeContext(ALL);

    await ctx.ai.listModels('p1');
    expect(vi.mocked(ai.listModels)).toHaveBeenCalledWith('p1');
    await ctx.ai.refreshModels('p1', { force: true });
    expect(vi.mocked(ai.refreshModels)).toHaveBeenCalledWith('p1', {
      force: true,
    });
    await ctx.files.pickImages();
    expect(files.pickImages).toHaveBeenCalledTimes(1);
    const id = await ctx.notify.schedule({ title: '提醒' });
    expect(id).toBe('ntf-1');
    // Owner binding: the plugin id is injected by the host wrapper.
    expect(vi.mocked(notify.scheduleFor)).toHaveBeenCalledWith('ai-chat', {
      title: '提醒',
    });
    await ctx.notify.cancel('ntf-1');
    expect(vi.mocked(notify.cancelFor)).toHaveBeenCalledWith(
      'ai-chat',
      'ntf-1',
    );
    await expect(ctx.notify.requestPermission()).resolves.toBe('granted');
  });

  it('gates each capability on its own permission independently', async () => {
    const { ctx } = makeContext(['ai.use']);
    await expect(ctx.ai.getProfiles()).resolves.toEqual([]);
    expect(() => ctx.files.pickImages()).toThrow(/files\.read/);
    expect(ctx.hasPermission('ai.use')).toBe(true);
    expect(ctx.hasPermission('files.read')).toBe(false);
  });

  it('passes storage and manifest through untouched', () => {
    const { ctx, storage } = makeContext(ALL);
    expect(ctx.pluginId).toBe('ai-chat');
    expect(ctx.manifest).toBe(MANIFEST);
    expect(ctx.storage).toBe(storage);
    expect(ctx.ui).toEqual({});
  });

  it('revocation takes effect immediately on the live context', async () => {
    const { ctx, gateway } = makeContext(['ai.use']);
    await expect(ctx.ai.getProfiles()).resolves.toEqual([]);
    gateway.revoke('ai-chat', ['ai.use']);
    expect(() => ctx.ai.getProfiles()).toThrow(/ai\.use/);
  });
});

describe('createPluginContext events/intents/dispose', () => {
  it('namespaces events per plugin', () => {
    const { ctx, bus } = makeContext(ALL);
    const handler = vi.fn();
    ctx.events.on('tick', handler);

    ctx.events.emit('tick', 42);

    expect(handler).toHaveBeenCalledWith(42, 'ai-chat:tick');
    expect(bus.listenerCount('ai-chat:tick')).toBe(1);
  });

  it('binds the plugin id when emitting intents and registers handlers', async () => {
    const { ctx, router, gateway } = makeContext(ALL);
    void gateway;
    const handler = vi.fn();
    const off = ctx.intents.on('reminder.create', handler);
    expect(router.hasHandler('reminder.create')).toBe(true);

    const result = await ctx.intents.emit('reminder.create', {
      title: '买菜',
    });
    expect(result).toEqual({ handled: true, intent: 'reminder.create' });
    expect(handler).toHaveBeenCalledWith({ title: '买菜' }, 'ai-chat');

    off();
    expect(router.hasHandler('reminder.create')).toBe(false);
  });

  it('disposeContext removes event subscriptions and intent handlers', () => {
    const { ctx, bus, router } = makeContext(ALL);
    const handler = vi.fn();
    ctx.events.on('tick', handler);
    ctx.intents.on('ai.ask', () => undefined);

    ctx.disposeContext();
    ctx.events.emit('tick');
    ctx.events.on('late', handler);
    ctx.events.emit('late');

    expect(handler).not.toHaveBeenCalled();
    expect(bus.listenerCount('ai-chat:tick')).toBe(0);
    expect(router.hasHandler('ai.ask')).toBe(false);
  });
});
