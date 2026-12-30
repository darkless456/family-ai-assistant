import type {
  FamilyPlugin,
  PluginContext,
  PluginManifest,
} from '@family-ai/plugin-sdk';
import { describe, expect, it, vi } from 'vitest';

import {
  PluginCompatibilityError,
  PluginNotFoundError,
  PluginRegistry,
  PluginRegistryError,
  satisfiesSdkRange,
} from './registry';

describe('satisfiesSdkRange', () => {
  it('accepts wildcards and exact versions', () => {
    expect(satisfiesSdkRange('0.1.0', '*')).toBe(true);
    expect(satisfiesSdkRange('0.1.0', '=0.1.0')).toBe(true);
    expect(satisfiesSdkRange('0.1.0', '0.1.0')).toBe(true);
    expect(satisfiesSdkRange('0.2.0', '=0.1.0')).toBe(false);
  });

  it('evaluates comparator ranges (AND within a group)', () => {
    expect(satisfiesSdkRange('0.1.0', '>=0.1.0 <1.0.0')).toBe(true);
    expect(satisfiesSdkRange('0.1.0', '>=0.2.0 <1.0.0')).toBe(false);
    expect(satisfiesSdkRange('1.0.0', '>=0.1.0 <1.0.0')).toBe(false);
    expect(satisfiesSdkRange('1.0.0', '>0.1.0')).toBe(true);
    expect(satisfiesSdkRange('0.1.0', '<=0.1.0')).toBe(true);
  });

  it('supports || alternatives', () => {
    expect(satisfiesSdkRange('0.1.0', '>=1.0.0 || =0.1.0')).toBe(true);
    expect(satisfiesSdkRange('0.5.0', '>=1.0.0 || =0.1.0')).toBe(false);
  });

  it('locks minor for ^0.x and stays in major for ^x', () => {
    expect(satisfiesSdkRange('0.1.9', '^0.1.0')).toBe(true);
    expect(satisfiesSdkRange('0.2.0', '^0.1.0')).toBe(false);
    expect(satisfiesSdkRange('1.9.9', '^1.2.0')).toBe(true);
    expect(satisfiesSdkRange('2.0.0', '^1.2.0')).toBe(false);
  });

  it('supports ~ patches', () => {
    expect(satisfiesSdkRange('0.1.9', '~0.1.0')).toBe(true);
    expect(satisfiesSdkRange('0.2.0', '~0.1.0')).toBe(false);
  });

  it('rejects garbage ranges and versions', () => {
    expect(satisfiesSdkRange('0.1.0', 'latest')).toBe(false);
    expect(satisfiesSdkRange('not-a-version', '*')).toBe(false);
  });

  it('enforces the ^ lower bound', () => {
    expect(satisfiesSdkRange('1.0.0', '^1.2.0')).toBe(false);
    expect(satisfiesSdkRange('1.1.9', '^1.2.0')).toBe(false);
    expect(satisfiesSdkRange('1.2.0', '^1.2.0')).toBe(true);
    expect(satisfiesSdkRange('0.0.9', '^0.1.0')).toBe(false);
  });

  it('empty || alternatives never match vacuously', () => {
    expect(satisfiesSdkRange('0.1.0', '>=9.9.9 ||')).toBe(false);
    expect(satisfiesSdkRange('0.1.0', '|| >=9.9.9')).toBe(false);
    expect(satisfiesSdkRange('0.1.0', '>=9.9.9 || =0.1.0 ||')).toBe(true);
  });

  it('tolerates whitespace between operator and version', () => {
    expect(satisfiesSdkRange('0.1.0', '>= 0.1.0')).toBe(true);
    expect(satisfiesSdkRange('0.1.0', '>= 0.2.0 < 1.0.0')).toBe(false);
    expect(satisfiesSdkRange('1.5.0', '^ 1.2.0')).toBe(true);
  });

  it('handles ^0.0.x, empty ranges and tilde lower bounds', () => {
    expect(satisfiesSdkRange('0.0.3', '^0.0.3')).toBe(true);
    expect(satisfiesSdkRange('0.0.4', '^0.0.3')).toBe(false);
    expect(satisfiesSdkRange('0.1.0', '')).toBe(true);
    expect(satisfiesSdkRange('0.1.0', '  ')).toBe(true);
    expect(satisfiesSdkRange('0.0.9', '~0.1.0')).toBe(false);
    expect(satisfiesSdkRange('0.1.0', '~0.1.0')).toBe(true);
  });
});

const DummyCard = () => null;
const DummyRoute = () => null;

function makePlugin(
  overrides: Partial<PluginManifest> = {},
  lifecycle: Partial<FamilyPlugin> = {},
): FamilyPlugin {
  return {
    manifest: {
      id: 'demo-plugin',
      name: 'Demo',
      version: '0.1.0',
      sdkRange: '>=0.1.0 <1.0.0',
      permissions: [],
      slots: { homeCard: DummyCard, route: DummyRoute },
      ...overrides,
    },
    ...lifecycle,
  };
}

function fakeCtx(pluginId = 'demo-plugin', disposeContext = vi.fn()) {
  return {
    pluginId,
    disposeContext,
  } as unknown as PluginContext & { disposeContext: ReturnType<typeof vi.fn> };
}

describe('PluginRegistry.register', () => {
  it('accepts a well-formed manifest', () => {
    const registry = new PluginRegistry();
    const plugin = makePlugin();
    registry.register(plugin);
    expect(registry.getPlugin('demo-plugin')).toBe(plugin);
    expect(registry.listPlugins()).toEqual([plugin]);
    expect(registry.isEnabled('demo-plugin')).toBe(false);
  });

  it('rejects invalid ids, duplicates, missing names and bad versions', () => {
    const registry = new PluginRegistry();
    for (const id of ['', 'Demo', '1demo', 'demo_plugin', '-demo', 'demo.plugin']) {
      expect(
        () => registry.register(makePlugin({ id })),
        `id=${JSON.stringify(id)}`,
      ).toThrow(PluginRegistryError);
    }
    expect(() =>
      registry.register(makePlugin({ name: '' })),
    ).toThrow(/must declare a name/);
    expect(() =>
      registry.register(makePlugin({ version: '1.0' })),
    ).toThrow(/invalid version/);
    expect(() =>
      registry.register(makePlugin({ version: 'v1.0.0' })),
    ).toThrow(/invalid version/);

    registry.register(makePlugin());
    expect(() => registry.register(makePlugin())).toThrow(
      /already registered/,
    );
  });

  it('rejects plugins incompatible with the host SDK version', () => {
    const registry = new PluginRegistry({ hostSdkVersion: '0.1.0' });
    expect(() =>
      registry.register(makePlugin({ sdkRange: '>=1.0.0 <2.0.0' })),
    ).toThrow(PluginCompatibilityError);
    registry.register(makePlugin({ sdkRange: '*' }));
    expect(registry.listPlugins()).toHaveLength(1);
  });
});

describe('PluginRegistry lifecycle', () => {
  it('enable runs init once and is idempotent', async () => {
    const registry = new PluginRegistry();
    const init = vi.fn(async () => undefined);
    registry.register(makePlugin({}, { init }));
    const ctx = fakeCtx();

    await registry.enable('demo-plugin', ctx);
    await registry.enable('demo-plugin', ctx);

    expect(init).toHaveBeenCalledTimes(1);
    expect(init).toHaveBeenCalledWith(ctx);
    expect(registry.isEnabled('demo-plugin')).toBe(true);
    expect(registry.listEnabledIds()).toEqual(['demo-plugin']);
  });

  it('does not mark a plugin enabled when init fails', async () => {
    const registry = new PluginRegistry();
    registry.register(
      makePlugin({}, {
        init: async () => {
          throw new Error('init boom');
        },
      }),
    );
    await expect(
      registry.enable('demo-plugin', fakeCtx()),
    ).rejects.toThrow('init boom');
    expect(registry.isEnabled('demo-plugin')).toBe(false);
  });

  it('disable runs dispose and context teardown, and is a no-op when absent', async () => {
    const registry = new PluginRegistry();
    const dispose = vi.fn(async () => undefined);
    registry.register(makePlugin({}, { dispose }));
    const ctx = fakeCtx();
    await registry.enable('demo-plugin', ctx);

    await registry.disable('demo-plugin');

    expect(dispose).toHaveBeenCalledWith(ctx);
    expect(ctx.disposeContext).toHaveBeenCalledTimes(1);
    expect(registry.isEnabled('demo-plugin')).toBe(false);

    await expect(registry.disable('demo-plugin')).resolves.toBeUndefined();
    await expect(registry.disable('never-registered')).resolves.toBeUndefined();
  });

  it('still cleans up when dispose throws', async () => {
    const registry = new PluginRegistry();
    registry.register(
      makePlugin({}, {
        dispose: async () => {
          throw new Error('dispose boom');
        },
      }),
    );
    const ctx = fakeCtx();
    await registry.enable('demo-plugin', ctx);

    await expect(registry.disable('demo-plugin')).rejects.toThrow(
      'dispose boom',
    );
    expect(registry.isEnabled('demo-plugin')).toBe(false);
    expect(ctx.disposeContext).toHaveBeenCalledTimes(1);
  });

  it('refuses to unregister enabled or unknown plugins', async () => {
    const registry = new PluginRegistry();
    registry.register(makePlugin());
    await registry.enable('demo-plugin', fakeCtx());

    expect(() => registry.unregister('demo-plugin')).toThrow(
      /disable it first/,
    );
    expect(() => registry.unregister('nope')).toThrow(PluginNotFoundError);
    expect(() => registry.getPlugin('nope')).toThrow(PluginNotFoundError);

    await registry.disable('demo-plugin');
    registry.unregister('demo-plugin');
    expect(registry.listPlugins()).toEqual([]);
  });

  it('enable/getSlotComponent reject unknown plugins', async () => {
    const registry = new PluginRegistry();
    await expect(registry.enable('nope', fakeCtx('nope'))).rejects.toThrow(
      PluginNotFoundError,
    );
    expect(() => registry.getSlotComponent('nope', 'route')).toThrow(
      PluginNotFoundError,
    );
  });
});

describe('PluginRegistry contributions', () => {
  it('returns slot components by name', () => {
    const registry = new PluginRegistry();
    registry.register(makePlugin());
    expect(registry.getSlotComponent('demo-plugin', 'route')).toBe(DummyRoute);
    expect(registry.getSlotComponent('demo-plugin', 'homeCard')).toBe(DummyCard);
    expect(registry.getSlotComponent('demo-plugin', 'settings')).toBeUndefined();
  });

  it('collects home cards and quick actions from enabled plugins only', async () => {
    const registry = new PluginRegistry();
    const action = { id: 'ask', label: '提问' };
    registry.register(makePlugin());
    registry.register(
      makePlugin(
        {
          id: 'second',
          slots: { quickAction: action },
        },
        {},
      ),
    );
    registry.register(makePlugin({ id: 'dormant', slots: { homeCard: DummyCard } }));

    await registry.enable('demo-plugin', fakeCtx());
    await registry.enable('second', fakeCtx('second'));

    expect(registry.collectHomeCards()).toEqual([
      { pluginId: 'demo-plugin', component: DummyCard },
    ]);
    expect(registry.collectQuickActions()).toEqual([
      { pluginId: 'second', action },
    ]);

    await registry.disable('demo-plugin');
    expect(registry.collectHomeCards()).toEqual([]);
  });
});
