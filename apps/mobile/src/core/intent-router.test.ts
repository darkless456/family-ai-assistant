import {
  IntentValidationError,
  UnknownIntentError,
} from '@family-ai/plugin-sdk';
import { describe, expect, it, vi } from 'vitest';

import { IntentRouter } from './intent-router';
import { PermissionDeniedError } from './permissions';

/** Grants notify.schedule + ai.use, denies everything else. */
function makeRouter(): IntentRouter {
  return new IntentRouter({
    permissions: (_pluginId, permission) =>
      permission === 'notify.schedule' || permission === 'ai.use',
  });
}

describe('IntentRouter.register', () => {
  it('rejects unknown intent names', () => {
    const router = makeRouter();
    expect(() =>
      router.register('nope.intent' as never, 'owner', () => undefined),
    ).toThrow(UnknownIntentError);
  });

  it('allows only one handler per intent and names the current owner', () => {
    const router = makeRouter();
    router.register('reminder.create', 'reminders', () => undefined);

    expect(router.hasHandler('reminder.create')).toBe(true);
    expect(() =>
      router.register('reminder.create', 'other', () => undefined),
    ).toThrow(/reminders/);
  });

  it('unregisters only for the owning plugin', () => {
    const router = makeRouter();
    router.register('reminder.create', 'reminders', () => undefined);

    expect(router.unregister('reminder.create', 'other')).toBe(false);
    expect(router.hasHandler('reminder.create')).toBe(true);
    expect(router.unregister('reminder.create', 'reminders')).toBe(true);
    expect(router.unregister('reminder.create', 'reminders')).toBe(false);
    expect(router.hasHandler('reminder.create')).toBe(false);
  });

  it('unregisterByOwner removes every handler of that plugin', () => {
    const router = makeRouter();
    router.register('reminder.create', 'reminders', () => undefined);
    router.register('ai.ask', 'reminders', () => undefined);
    router.register('shopping.addItems', 'shop', () => undefined);

    expect(router.unregisterByOwner('reminders')).toEqual(
      expect.arrayContaining(['reminder.create', 'ai.ask']),
    );
    expect(router.hasHandler('shopping.addItems')).toBe(true);
    expect(router.unregisterByOwner('reminders')).toEqual([]);
  });
});

describe('IntentRouter.emit', () => {
  it('routes a valid, permitted intent to the registered handler', async () => {
    const router = makeRouter();
    const handler = vi.fn(async () => undefined);
    router.register('reminder.create', 'reminders', handler);

    const result = await router.emit(
      'reminder.create',
      { title: '买菜', note: '带牛奶' },
      'ai-chat',
    );

    expect(result).toEqual({ handled: true, intent: 'reminder.create' });
    expect(handler).toHaveBeenCalledWith(
      { title: '买菜', note: '带牛奶' },
      'ai-chat',
    );
  });

  it('reports handled:false when no handler is registered', async () => {
    const router = makeRouter();
    await expect(
      router.emit('ai.ask', { prompt: '你好' }, 'ai-chat'),
    ).resolves.toEqual({ handled: false, intent: 'ai.ask' });
  });

  it('awaits async handlers and propagates handler failures', async () => {
    const router = makeRouter();
    let finished = false;
    router.register('ai.ask', 'ai-chat', async () => {
      await Promise.resolve();
      finished = true;
    });
    await router.emit('ai.ask', { prompt: '你好' }, 'ai-chat');
    expect(finished).toBe(true);

    const failing = makeRouter();
    failing.register('ai.ask', 'ai-chat', () => {
      throw new Error('handler boom');
    });
    await expect(
      failing.emit('ai.ask', { prompt: '你好' }, 'ai-chat'),
    ).rejects.toThrow('handler boom');
  });

  it('rejects unknown intents before any permission check', async () => {
    const router = makeRouter();
    await expect(
      router.emit('nope.intent', {}, 'ai-chat'),
    ).rejects.toBeInstanceOf(UnknownIntentError);
  });

  it('rejects invalid payloads with an IntentValidationError listing all problems', async () => {
    const router = makeRouter();
    const handler = vi.fn();
    router.register('shopping.addItems', 'shop', handler);

    const error = await router
      .emit('shopping.addItems', { items: [{ quantity: 0 }] } as never, 'ai-chat')
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(IntentValidationError);
    const validation = error as IntentValidationError;
    expect(validation.intent).toBe('shopping.addItems');
    expect(validation.errors.length).toBeGreaterThanOrEqual(2);
    expect(handler).not.toHaveBeenCalled();
  });

  it('rejects emitters missing the intent permission', async () => {
    const router = makeRouter();
    const handler = vi.fn();
    router.register('shopping.addItems', 'shop', handler);

    const error = await router
      .emit('shopping.addItems', { items: [{ name: '牛奶' }] }, 'ai-chat')
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(PermissionDeniedError);
    const denied = error as PermissionDeniedError;
    expect(denied.pluginId).toBe('ai-chat');
    expect(denied.missingPermissions).toEqual(['shopping.manage']);
    expect(handler).not.toHaveBeenCalled();
  });

  it('validates before checking permissions (bad payload wins over denial)', async () => {
    const router = makeRouter();
    await expect(
      router.emit('shopping.addItems', { items: [] } as never, 'ai-chat'),
    ).rejects.toBeInstanceOf(IntentValidationError);
  });
});
