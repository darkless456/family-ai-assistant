import type { PluginContext } from '@family-ai/plugin-sdk';
import { afterEach, describe, expect, it } from 'vitest';

import {
  clearRuntimeCtx,
  getRuntimeCtx,
  setRuntimeCtx,
  usePluginCtx,
} from './runtime';

function fakeCtx(id: string): PluginContext {
  return { pluginId: id } as unknown as PluginContext;
}

afterEach(() => {
  clearRuntimeCtx();
});

describe('runtime ctx holder', () => {
  it('starts empty and round-trips set/clear', () => {
    expect(getRuntimeCtx()).toBeNull();
    const ctx = fakeCtx('ai-chat');
    setRuntimeCtx(ctx);
    expect(getRuntimeCtx()).toBe(ctx);
    clearRuntimeCtx();
    expect(getRuntimeCtx()).toBeNull();
  });

  it('usePluginCtx prefers the assembler-provided ctx', () => {
    const holder = fakeCtx('holder');
    const prop = fakeCtx('prop');
    setRuntimeCtx(holder);
    expect(usePluginCtx(prop)).toBe(prop);
    expect(usePluginCtx()).toBe(holder);
    expect(usePluginCtx(null)).toBe(holder);
    expect(usePluginCtx(undefined)).toBe(holder);
  });

  it('usePluginCtx returns null when neither source provides a ctx', () => {
    expect(usePluginCtx()).toBeNull();
    expect(usePluginCtx(null)).toBeNull();
  });
});
