import { describe, expect, it, vi } from 'vitest';

import { NotifyService } from './notify-service';
import { NotificationNotOwnedError, NotifyError } from './types';
import type { NotifyAdapter, NotifyPermission } from './types';

function makeAdapter(permission: NotifyPermission = 'granted') {
  const adapter: NotifyAdapter = {
    requestPermission: vi.fn(async () => permission),
    schedule: vi.fn(async () => undefined),
    cancel: vi.fn(async () => undefined),
  };
  return adapter;
}

describe('NotifyService without an adapter', () => {
  it('fails every operation with a clear error', async () => {
    const service = new NotifyService(null);
    await expect(service.scheduleFor('ai-chat', { title: 't' })).rejects.toThrow(
      NotifyError,
    );
    await expect(service.scheduleFor('ai-chat', { title: 't' })).rejects.toThrow(
      /not configured/,
    );
    await expect(service.cancelFor('ai-chat', 'x')).rejects.toThrow(NotifyError);
    await expect(service.requestPermission()).rejects.toThrow(NotifyError);
    await expect(service.schedule({ title: 't' })).rejects.toThrow(NotifyError);
  });
});

describe('NotifyService.scheduleFor', () => {
  it('schedules under the owner plugin and returns the generated id', async () => {
    const adapter = makeAdapter();
    const service = new NotifyService(adapter);

    const id = await service.scheduleFor('ai-chat', { title: '提醒', body: '喝水' });

    expect(id).toMatch(/^ntf_/);
    expect(adapter.schedule).toHaveBeenCalledWith(
      expect.objectContaining({
        id,
        pluginId: 'ai-chat',
        title: '提醒',
        body: '喝水',
      }),
    );
    expect(service.listFor('ai-chat').map((n) => n.id)).toEqual([id]);
    expect(service.listFor('shop')).toEqual([]);
  });

  it('rejects empty titles before touching the adapter', async () => {
    const adapter = makeAdapter();
    const service = new NotifyService(adapter);
    await expect(
      service.scheduleFor('ai-chat', { title: '' }),
    ).rejects.toThrow(/title/);
    expect(adapter.schedule).not.toHaveBeenCalled();
    expect(service.listFor('ai-chat')).toEqual([]);
  });

  it('refuses to schedule without granted permission', async () => {
    const adapter = makeAdapter('denied');
    const service = new NotifyService(adapter);
    await expect(
      service.scheduleFor('ai-chat', { title: 't' }),
    ).rejects.toThrow(/not granted/);
    expect(adapter.schedule).not.toHaveBeenCalled();
  });

  it('caches a granted permission instead of re-asking the OS', async () => {
    const adapter = makeAdapter('granted');
    const service = new NotifyService(adapter);
    await service.scheduleFor('ai-chat', { title: 'one' });
    await service.scheduleFor('ai-chat', { title: 'two' });
    expect(adapter.requestPermission).toHaveBeenCalledTimes(1);
  });

  it('re-asks permission when the previous answer was not granted', async () => {
    const answers: NotifyPermission[] = ['undetermined', 'granted'];
    const adapter = makeAdapter();
    vi.mocked(adapter.requestPermission).mockImplementation(async () =>
      answers.shift() ?? 'denied',
    );
    const service = new NotifyService(adapter);

    await expect(
      service.scheduleFor('ai-chat', { title: 't' }),
    ).rejects.toThrow(/not granted/);
    await expect(service.scheduleFor('ai-chat', { title: 't' })).resolves.toMatch(
      /^ntf_/,
    );
    expect(adapter.requestPermission).toHaveBeenCalledTimes(2);
  });

  it('does not record the notification when the adapter fails', async () => {
    const adapter = makeAdapter();
    vi.mocked(adapter.schedule).mockRejectedValue(new Error('os boom'));
    const service = new NotifyService(adapter);
    await expect(
      service.scheduleFor('ai-chat', { title: 't' }),
    ).rejects.toThrow('os boom');
    expect(service.listFor('ai-chat')).toEqual([]);
  });
});

describe('NotifyService ownership', () => {
  it('host schedule()/cancel() operate in the host namespace', async () => {
    const adapter = makeAdapter();
    const service = new NotifyService(adapter);
    const id = await service.schedule({ title: 'host notice' });
    expect(service.listFor('host').map((n) => n.id)).toEqual([id]);
    await service.cancel(id);
    expect(adapter.cancel).toHaveBeenCalledWith(id);
    expect(service.listFor('host')).toEqual([]);
  });

  it("a plugin cannot cancel another plugin's notification", async () => {
    const adapter = makeAdapter();
    const service = new NotifyService(adapter);
    const id = await service.scheduleFor('ai-chat', { title: 't' });

    await expect(service.cancelFor('shop', id)).rejects.toBeInstanceOf(
      NotificationNotOwnedError,
    );
    await expect(service.cancelFor('host', id)).rejects.toThrow(NotificationNotOwnedError);
    expect(adapter.cancel).not.toHaveBeenCalled();
    expect(service.listFor('ai-chat')).toHaveLength(1);
  });

  it('rejects cancelling unknown notifications', async () => {
    const service = new NotifyService(makeAdapter());
    await expect(service.cancelFor('ai-chat', 'ntf_missing')).rejects.toThrow(
      NotificationNotOwnedError,
    );
  });

  it('forgetting happens only after the adapter cancels', async () => {
    const adapter = makeAdapter();
    const service = new NotifyService(adapter);
    const id = await service.scheduleFor('ai-chat', { title: 't' });
    vi.mocked(adapter.cancel).mockRejectedValueOnce(new Error('os boom'));

    await expect(service.cancelFor('ai-chat', id)).rejects.toThrow('os boom');
    expect(service.listFor('ai-chat')).toHaveLength(1);

    await service.cancelFor('ai-chat', id);
    expect(service.listFor('ai-chat')).toEqual([]);
  });
});

describe('NotifyService.requestPermission', () => {
  it('delegates to the adapter and caches the outcome', async () => {
    const adapter = makeAdapter('granted');
    const service = new NotifyService(adapter);
    await expect(service.requestPermission()).resolves.toBe('granted');
    // A later schedule reuses the cached grant without re-asking.
    await service.scheduleFor('ai-chat', { title: 't' });
    expect(adapter.requestPermission).toHaveBeenCalledTimes(1);
  });
});
