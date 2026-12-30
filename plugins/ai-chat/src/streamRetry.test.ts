import { afterEach, describe, expect, it, vi } from 'vitest';

import type { StreamChatResult } from '@family-ai/plugin-sdk';

import {
  abortableDelay,
  runStreamWithAutoRetry,
  type StreamChatAttempt,
} from './streamRetry';

function result(partial: Partial<StreamChatResult> = {}): StreamChatResult {
  return { content: '', reasoning: '', ...partial };
}

function httpError(status: number): Error {
  return Object.assign(new Error(`Gateway request failed with HTTP ${status}`), {
    status,
  });
}

function recordingWait(delays: number[]) {
  return vi.fn(async (ms: number) => {
    delays.push(ms);
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe('runStreamWithAutoRetry', () => {
  it('succeeds on the first attempt without scheduling retries', async () => {
    const streamChat: StreamChatAttempt = vi.fn(async (callbacks) => {
      callbacks.onContent('你');
      callbacks.onContent('好');
      callbacks.onReasoning('思考');
      return result({ content: '你好', reasoning: '思考', model: 'm-1' });
    });
    const contents: string[] = [];
    const scheduled: number[] = [];
    const outcome = await runStreamWithAutoRetry({
      streamChat,
      signal: new AbortController().signal,
      onContent: (text) => contents.push(text),
      onRetryScheduled: (n) => scheduled.push(n),
      wait: recordingWait([]),
    });
    expect(streamChat).toHaveBeenCalledTimes(1);
    expect(contents).toEqual(['你', '你好']);
    expect(scheduled).toEqual([]);
    expect(outcome).toEqual({
      status: 'done',
      content: '你好',
      reasoning: '思考',
      model: 'm-1',
      finishReason: undefined,
      retryCount: 0,
    });
  });

  it('falls back to the accumulated buffer when the result text is empty', async () => {
    const streamChat: StreamChatAttempt = vi.fn(async (callbacks) => {
      callbacks.onContent('abc');
      return result();
    });
    const outcome = await runStreamWithAutoRetry({
      streamChat,
      signal: new AbortController().signal,
    });
    expect(outcome).toMatchObject({ status: 'done', content: 'abc' });
  });

  it('retries transient failures with 1s/2s backoff and then succeeds', async () => {
    const delays: number[] = [];
    const scheduled: number[] = [];
    const streamChat = vi
      .fn<StreamChatAttempt>()
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockRejectedValueOnce(httpError(503))
      .mockResolvedValue(result({ content: '好了' }));
    const outcome = await runStreamWithAutoRetry({
      streamChat,
      signal: new AbortController().signal,
      onRetryScheduled: (n) => scheduled.push(n),
      wait: recordingWait(delays),
    });
    expect(streamChat).toHaveBeenCalledTimes(3);
    expect(delays).toEqual([1000, 2000]);
    expect(scheduled).toEqual([1, 2]);
    expect(outcome).toMatchObject({
      status: 'done',
      content: '好了',
      retryCount: 2,
    });
  });

  it('regenerates from scratch after a mid-stream drop instead of appending', async () => {
    const contents: string[] = [];
    const reasonings: string[] = [];
    const streamChat = vi
      .fn<StreamChatAttempt>()
      .mockImplementationOnce(async (callbacks) => {
        callbacks.onContent('半截');
        callbacks.onReasoning('旧思考');
        throw new Error('socket hang up');
      })
      .mockImplementationOnce(async (callbacks) => {
        callbacks.onContent('完整');
        return result({ content: '完整回复' });
      });
    const outcome = await runStreamWithAutoRetry({
      streamChat,
      signal: new AbortController().signal,
      onContent: (text) => contents.push(text),
      onReasoning: (text) => reasonings.push(text),
      wait: recordingWait([]),
    });
    // Second attempt's buffer restarts at '', so its first delta replaces
    // the failed attempt's partial rather than appending to it.
    expect(contents).toEqual(['半截', '完整']);
    expect(reasonings).toEqual(['旧思考']);
    // Stale reasoning from the failed attempt must not leak into the result.
    expect(outcome).toMatchObject({
      status: 'done',
      content: '完整回复',
      reasoning: '',
      retryCount: 1,
    });
  });

  it('gives up after the retry budget and reports the last error', async () => {
    const delays: number[] = [];
    const failure = new TypeError('Network request failed');
    const streamChat = vi
      .fn<StreamChatAttempt>()
      .mockRejectedValue(failure);
    const outcome = await runStreamWithAutoRetry({
      streamChat,
      signal: new AbortController().signal,
      wait: recordingWait(delays),
    });
    // 1 initial attempt + MAX_AUTO_RETRIES (3) automatic retries.
    expect(streamChat).toHaveBeenCalledTimes(4);
    expect(delays).toEqual([1000, 2000, 4000]);
    expect(outcome.status).toBe('error');
    if (outcome.status === 'error') {
      expect(outcome.error).toBe(failure);
      expect(outcome.retryCount).toBe(3);
    }
  });

  it('honours a custom retry budget', async () => {
    const delays: number[] = [];
    const streamChat = vi
      .fn<StreamChatAttempt>()
      .mockRejectedValue(new TypeError('Network request failed'));
    const outcome = await runStreamWithAutoRetry({
      streamChat,
      signal: new AbortController().signal,
      wait: recordingWait(delays),
      maxRetries: 1,
    });
    expect(streamChat).toHaveBeenCalledTimes(2);
    expect(delays).toEqual([1000]);
    expect(outcome).toMatchObject({ status: 'error', retryCount: 1 });
  });

  it('does not retry deterministic errors', async () => {
    const delays: number[] = [];
    const scheduled: number[] = [];
    const streamChat = vi
      .fn<StreamChatAttempt>()
      .mockRejectedValue(httpError(401));
    const outcome = await runStreamWithAutoRetry({
      streamChat,
      signal: new AbortController().signal,
      onRetryScheduled: (n) => scheduled.push(n),
      wait: recordingWait(delays),
    });
    expect(streamChat).toHaveBeenCalledTimes(1);
    expect(delays).toEqual([]);
    expect(scheduled).toEqual([]);
    expect(outcome).toMatchObject({ status: 'error', retryCount: 0 });
  });

  it('treats a user abort mid-request as aborted, never retried', async () => {
    const controller = new AbortController();
    const streamChat = vi
      .fn<StreamChatAttempt>()
      .mockImplementation(async (callbacks) => {
        callbacks.onContent('一半');
        controller.abort();
        throw new DOMException('The operation was aborted', 'AbortError');
      });
    const outcome = await runStreamWithAutoRetry({
      streamChat,
      signal: controller.signal,
      wait: recordingWait([]),
    });
    expect(streamChat).toHaveBeenCalledTimes(1);
    expect(outcome).toMatchObject({
      status: 'aborted',
      content: '一半',
      retryCount: 0,
    });
  });

  it('stops during the backoff wait without counting the unstarted retry', async () => {
    const controller = new AbortController();
    const streamChat = vi
      .fn<StreamChatAttempt>()
      .mockRejectedValue(new TypeError('Network request failed'));
    // Default (abortable) wait: resolves as soon as the signal aborts.
    const wait = vi.fn(
      async (ms: number, signal: AbortSignal) =>
        abortableDelay(ms, signal),
    );
    const promise = runStreamWithAutoRetry({
      streamChat,
      signal: controller.signal,
      wait,
    });
    await vi.waitFor(() => expect(wait).toHaveBeenCalledTimes(1));
    controller.abort();
    const outcome = await promise;
    expect(streamChat).toHaveBeenCalledTimes(1);
    expect(outcome).toMatchObject({ status: 'aborted', retryCount: 0 });
  });

  it('does not start any attempt when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const streamChat = vi.fn<StreamChatAttempt>();
    const outcome = await runStreamWithAutoRetry({
      streamChat,
      signal: controller.signal,
    });
    expect(streamChat).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ status: 'aborted', retryCount: 0 });
  });
});

describe('abortableDelay', () => {
  it('resolves after the delay', async () => {
    vi.useFakeTimers();
    let resolved = false;
    const promise = abortableDelay(
      1000,
      new AbortController().signal,
    ).then(() => {
      resolved = true;
    });
    await vi.advanceTimersByTimeAsync(999);
    expect(resolved).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await promise;
    expect(resolved).toBe(true);
  });

  it('resolves immediately on abort and clears the timer', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    let resolved = false;
    const promise = abortableDelay(5000, controller.signal).then(() => {
      resolved = true;
    });
    controller.abort();
    await promise;
    expect(resolved).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('resolves immediately when already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      abortableDelay(5000, controller.signal),
    ).resolves.toBeUndefined();
  });
});

describe('runStreamWithAutoRetry residual branches', () => {
  it('non-empty result content overrides a diverged callback buffer', async () => {
    const streamChat: StreamChatAttempt = vi.fn(async (callbacks) => {
      callbacks.onContent('streamed');
      callbacks.onReasoning('buffered-thinking');
      return result({ content: 'authoritative', reasoning: 'final-thinking' });
    });
    const outcome = await runStreamWithAutoRetry({
      streamChat,
      signal: new AbortController().signal,
    });
    expect(outcome).toMatchObject({
      status: 'done',
      content: 'authoritative',
      reasoning: 'final-thinking',
    });
  });

  it('maxRetries 0 (and negative, clamped) means a single attempt', async () => {
    for (const maxRetries of [0, -3]) {
      const streamChat: StreamChatAttempt = vi.fn(async () => {
        throw httpError(503);
      });
      const delays: number[] = [];
      const outcome = await runStreamWithAutoRetry({
        streamChat,
        signal: new AbortController().signal,
        wait: recordingWait(delays),
        maxRetries,
      });
      expect(outcome.status).toBe('error');
      expect(streamChat).toHaveBeenCalledTimes(1);
      expect(delays).toEqual([]);
    }
  });

  it('error outcome preserves the last attempt partial buffers', async () => {
    let attempt = 0;
    const streamChat: StreamChatAttempt = vi.fn(async (callbacks) => {
      attempt += 1;
      callbacks.onContent(`try${attempt}-partial`);
      callbacks.onReasoning(`think${attempt}`);
      throw httpError(503);
    });
    const outcome = await runStreamWithAutoRetry({
      streamChat,
      signal: new AbortController().signal,
      wait: recordingWait([]),
      maxRetries: 1,
    });
    expect(outcome).toMatchObject({
      status: 'error',
      content: 'try2-partial',
      reasoning: 'think2',
      retryCount: 1,
    });
  });

  it('retry success passes through model and finishReason', async () => {
    let attempt = 0;
    const streamChat: StreamChatAttempt = vi.fn(async () => {
      attempt += 1;
      if (attempt === 1) {
        throw httpError(429);
      }
      return result({ content: 'ok', model: 'm-2', finishReason: 'stop' });
    });
    const outcome = await runStreamWithAutoRetry({
      streamChat,
      signal: new AbortController().signal,
      wait: recordingWait([]),
    });
    expect(outcome).toEqual({
      status: 'done',
      content: 'ok',
      reasoning: '',
      model: 'm-2',
      finishReason: 'stop',
      retryCount: 1,
    });
  });
});
