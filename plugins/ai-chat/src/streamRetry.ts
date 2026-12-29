import type { StreamChatResult } from '@family-ai/plugin-sdk';

import {
  getAutoRetryDelayMs,
  isRetryableError,
  MAX_AUTO_RETRIES,
} from './domain';

/**
 * Backoff wait that ends immediately when the user stops generation, so
 * 停止 during the gap between auto-retries does not sit out the timer.
 * Resolves (never rejects) — callers re-check `signal.aborted`.
 */
export function abortableDelay(
  ms: number,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export interface StreamAttemptCallbacks {
  onContent: (delta: string) => void;
  onReasoning: (delta: string) => void;
}

/** One streaming attempt; rejects on failure (host error, internal type). */
export type StreamChatAttempt = (
  callbacks: StreamAttemptCallbacks,
) => Promise<StreamChatResult>;

export type StreamRunOutcome =
  | {
      status: 'done';
      content: string;
      reasoning: string;
      model?: string;
      finishReason?: string;
      retryCount: number;
    }
  | {
      status: 'error';
      error: unknown;
      content: string;
      reasoning: string;
      retryCount: number;
    }
  | {
      status: 'aborted';
      content: string;
      reasoning: string;
      retryCount: number;
    };

export interface RunStreamWithAutoRetryOptions {
  streamChat: StreamChatAttempt;
  signal: AbortSignal;
  /** Accumulated per-attempt buffer (restarts from '' on each retry). */
  onContent?: (content: string) => void;
  onReasoning?: (reasoning: string) => void;
  /** Fired before each backoff wait with the upcoming retry number (1-based). */
  onRetryScheduled?: (retryCount: number) => void;
  /** Injectable for tests; defaults to {@link abortableDelay}. */
  wait?: (ms: number, signal: AbortSignal) => Promise<void>;
  maxRetries?: number;
}

/**
 * Run one chat reply with automatic retries on transient failures
 * (overseas gateway drops/hangs are routine): exponential backoff via
 * `getAutoRetryDelayMs`, at most `maxRetries` retries after the first
 * attempt. User abort — mid-request or during the backoff wait — ends
 * the run as `aborted` and is never retried; non-retryable errors end
 * as `error` immediately. Each attempt buffers from scratch (there is
 * no resume): the failed attempt's partial stays visible to `onContent`
 * consumers until the next attempt's first delta replaces it.
 */
export async function runStreamWithAutoRetry(
  options: RunStreamWithAutoRetryOptions,
): Promise<StreamRunOutcome> {
  const { streamChat, signal, onContent, onReasoning, onRetryScheduled } =
    options;
  const wait = options.wait ?? abortableDelay;
  const maxRetries = Math.max(
    0,
    options.maxRetries ?? MAX_AUTO_RETRIES,
  );

  let content = '';
  let reasoning = '';
  for (let retryCount = 0; ; retryCount += 1) {
    if (signal.aborted) {
      return { status: 'aborted', content, reasoning, retryCount };
    }
    content = '';
    reasoning = '';
    try {
      const result = await streamChat({
        onContent: (delta) => {
          content += delta;
          onContent?.(content);
        },
        onReasoning: (delta) => {
          reasoning += delta;
          onReasoning?.(reasoning);
        },
      });
      return {
        status: 'done',
        content: result.content !== '' ? result.content : content,
        reasoning: result.reasoning !== '' ? result.reasoning : reasoning,
        model: result.model,
        finishReason: result.finishReason,
        retryCount,
      };
    } catch (error) {
      // Our own signal is the authoritative aborted discriminator; the
      // host error type is host-internal (design §7).
      if (signal.aborted) {
        return { status: 'aborted', content, reasoning, retryCount };
      }
      if (retryCount >= maxRetries || !isRetryableError(error)) {
        return { status: 'error', error, content, reasoning, retryCount };
      }
      // Transient failure with budget left: flag the upcoming retry,
      // then wait out the backoff (immediately cancellable via 停止).
      // A retry stopped during the wait never started, so it does not
      // count as performed.
      onRetryScheduled?.(retryCount + 1);
      await wait(getAutoRetryDelayMs(retryCount + 1), signal);
      if (signal.aborted) {
        return { status: 'aborted', content, reasoning, retryCount };
      }
    }
  }
}
