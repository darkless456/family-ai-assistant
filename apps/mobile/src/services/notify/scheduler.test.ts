import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DuplicateJobError, JobScheduler } from './scheduler';
import type { BackgroundJobDescriptor } from './types';

function job(id: string, pluginId = 'ai-chat'): BackgroundJobDescriptor {
  return { id, pluginId, intervalMs: 1000 };
}

describe('JobScheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('rejects duplicate job ids', () => {
    const scheduler = new JobScheduler();
    scheduler.register(job('j1'), () => undefined);
    expect(() => scheduler.register(job('j1'), () => undefined)).toThrow(
      DuplicateJobError,
    );
    expect(() => scheduler.register(job('j1'), () => undefined)).toThrow(
      /j1/,
    );
  });

  it('lists registered descriptors', () => {
    const scheduler = new JobScheduler();
    scheduler.register(job('j1'), () => undefined);
    scheduler.register(job('j2', 'shop'), () => undefined);
    expect(scheduler.listJobs().map((d) => d.id)).toEqual(['j1', 'j2']);
  });

  it('runs jobs on their interval only while started', async () => {
    const scheduler = new JobScheduler();
    const handler = vi.fn();
    scheduler.register(job('j1'), handler);

    await vi.advanceTimersByTimeAsync(5000);
    expect(handler).not.toHaveBeenCalled();

    scheduler.start();
    await vi.advanceTimersByTimeAsync(3000);
    expect(handler).toHaveBeenCalledTimes(3);

    scheduler.stop();
    await vi.advanceTimersByTimeAsync(3000);
    expect(handler).toHaveBeenCalledTimes(3);
  });

  it('starts timers for jobs registered after start()', async () => {
    const scheduler = new JobScheduler();
    scheduler.start();
    const handler = vi.fn();
    scheduler.register(job('late'), handler);

    await vi.advanceTimersByTimeAsync(2000);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('does not double timers when start() is called repeatedly', async () => {
    const scheduler = new JobScheduler();
    const handler = vi.fn();
    scheduler.register(job('j1'), handler);
    scheduler.start();
    scheduler.start();

    await vi.advanceTimersByTimeAsync(1000);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('swallows handler failures so the schedule survives', async () => {
    const scheduler = new JobScheduler();
    const syncBoom = vi.fn(() => {
      throw new Error('job boom');
    });
    const asyncBoom = vi.fn(async () => {
      throw new Error('async boom');
    });
    scheduler.register(job('sync'), syncBoom);
    scheduler.register(job('async'), asyncBoom);
    scheduler.start();

    await vi.advanceTimersByTimeAsync(2000);
    expect(syncBoom).toHaveBeenCalledTimes(2);
    expect(asyncBoom).toHaveBeenCalledTimes(2);
  });

  it('unregister stops the timer and tolerates unknown ids', async () => {
    const scheduler = new JobScheduler();
    const handler = vi.fn();
    scheduler.register(job('j1'), handler);
    scheduler.start();
    scheduler.unregister('j1');
    scheduler.unregister('j1');

    await vi.advanceTimersByTimeAsync(3000);
    expect(handler).not.toHaveBeenCalled();
    expect(scheduler.listJobs()).toEqual([]);
  });

  it('unregisterByPlugin removes only that plugin jobs and reports ids', async () => {
    const scheduler = new JobScheduler();
    const mine = vi.fn();
    const theirs = vi.fn();
    scheduler.register(job('a', 'ai-chat'), mine);
    scheduler.register(job('b', 'ai-chat'), mine);
    scheduler.register(job('c', 'shop'), theirs);
    scheduler.start();

    expect(scheduler.unregisterByPlugin('ai-chat')).toEqual(['a', 'b']);
    expect(scheduler.unregisterByPlugin('ai-chat')).toEqual([]);
    expect(scheduler.listJobs().map((d) => d.id)).toEqual(['c']);

    await vi.advanceTimersByTimeAsync(1000);
    expect(mine).not.toHaveBeenCalled();
    expect(theirs).toHaveBeenCalledTimes(1);
  });

  it('runJobNow invokes immediately and rejects unknown ids', async () => {
    const scheduler = new JobScheduler();
    const handler = vi.fn(async () => undefined);
    scheduler.register(job('j1'), handler);

    await scheduler.runJobNow('j1');
    expect(handler).toHaveBeenCalledTimes(1);
    await expect(scheduler.runJobNow('missing')).rejects.toThrow(/missing/);
  });

  it('runJobNow propagates handler failures to the caller', async () => {
    const scheduler = new JobScheduler();
    scheduler.register(job('j1'), async () => {
      throw new Error('run boom');
    });
    await expect(scheduler.runJobNow('j1')).rejects.toThrow('run boom');
  });
});
