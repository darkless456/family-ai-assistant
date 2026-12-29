import { describe, expect, it } from 'vitest';

import {
  AUTO_RETRY_BASE_DELAY_MS,
  AUTO_RETRY_MAX_DELAY_MS,
  MAX_AUTO_RETRIES,
  MESSAGE_STATUS_LABELS,
  THINKING_LABELS,
  THINKING_LEVELS,
  THINKING_TIPS,
  buildHistory,
  buildMessageMeta,
  cleanGeneratedTitle,
  createId,
  firstProfileId,
  formatSessionListTime,
  getAutoRetryDelayMs,
  isProfileAvailable,
  isRetryableError,
  isThinkingLevel,
  makeTitle,
  mergeSettings,
  normalizeErrorMessage,
  normalizeSelectionForPicker,
  resetMessageForRetry,
  resolveSelectionFallback,
  retryTargetIdForMessage,
  shortModelName,
  shouldRenderMessageBubble,
  shouldShowRetryButton,
  upsertSession,
} from './domain';
import type { ChatStoredMessage, SelectionState } from './types';

let seq = 0;
function msg(
  partial: Partial<ChatStoredMessage>,
): ChatStoredMessage {
  seq += 1;
  return {
    id: `m-${seq}`,
    sessionId: 's-1',
    role: 'user',
    text: `text-${seq}`,
    status: 'done',
    createdAt: seq,
    ...partial,
  };
}

describe('makeTitle', () => {
  it('takes the first non-empty line, trimmed to 24 chars', () => {
    expect(makeTitle('\n\n  今天天气怎么样？很长很长很长很长很长很长很长  ')).toBe(
      '今天天气怎么样？很长很长很长很长很长很长很长',
    );
    expect(makeTitle('  你好  ')).toBe('你好');
  });

  it('falls back to the default title for blank text', () => {
    expect(makeTitle('  \n ')).toBe('新对话');
  });
});

describe('cleanGeneratedTitle', () => {
  it('passes a plain title through', () => {
    expect(cleanGeneratedTitle('如何学习吉他')).toBe('如何学习吉他');
  });

  it('strips quotes, prefix and trailing punctuation', () => {
    expect(cleanGeneratedTitle('“标题：春天旅游计划。”')).toBe('春天旅游计划');
    expect(cleanGeneratedTitle('# 我的旅行计划！')).toBe('我的旅行计划');
  });

  it('takes the first non-empty line', () => {
    expect(cleanGeneratedTitle('\n猫咪喂养指南\n这是多余的解释')).toBe(
      '猫咪喂养指南',
    );
  });

  it('returns null when nothing usable remains', () => {
    expect(cleanGeneratedTitle('  \n ')).toBeNull();
    expect(cleanGeneratedTitle('“”')).toBeNull();
    expect(cleanGeneratedTitle('。')).toBeNull();
  });

  it('caps at 24 characters', () => {
    const cleaned = cleanGeneratedTitle('字'.repeat(30));
    expect(cleaned).not.toBeNull();
    expect(Array.from(cleaned ?? '')).toHaveLength(24);
  });
});

describe('mergeSettings', () => {
  it('defaults thinking to medium and installs the default prompt', () => {
    const merged = mergeSettings(null);
    expect(merged.thinkingLevel).toBe('medium');
    expect(merged.systemPrompt).toContain('家庭AI管家');
    expect(merged.profileId).toBeUndefined();
  });

  it('keeps an explicitly cleared system prompt empty', () => {
    expect(mergeSettings({ systemPrompt: '' }).systemPrompt).toBe('');
  });

  it('rejects invalid thinking levels and blank ids', () => {
    const merged = mergeSettings({
      thinkingLevel: 'xhigh' as never,
      profileId: '  ',
      modelId: '',
    });
    expect(merged.thinkingLevel).toBe('medium');
    expect(merged.profileId).toBeUndefined();
    expect(merged.modelId).toBeUndefined();
  });
});

describe('buildHistory', () => {
  it('includes system prompt, users and done assistants only', () => {
    const history = buildHistory(
      [
        msg({ role: 'user', text: '你好' }),
        msg({
          role: 'assistant',
          text: '您好',
          status: 'done',
          reasoning: 'secret thinking',
        }),
        msg({ role: 'assistant', text: '出错', status: 'error' }),
        msg({ role: 'assistant', text: '停了', status: 'aborted' }),
        msg({ role: 'assistant', text: '生成中', status: 'streaming' }),
        msg({ role: 'user', text: '在吗' }),
      ],
      '系统提示',
    );
    expect(history).toEqual([
      { role: 'system', content: '系统提示' },
      { role: 'user', content: '你好' },
      { role: 'assistant', content: '您好' },
      { role: 'user', content: '在吗' },
    ]);
  });

  it('omits a blank system prompt', () => {
    expect(buildHistory([msg({ text: 'hi' })], '  ')).toEqual([
      { role: 'user', content: 'hi' },
    ]);
  });

  it('keeps the tail within the message window', () => {
    const messages = Array.from({ length: 25 }, (_, i) =>
      msg({ text: `u${i}` }),
    );
    const history = buildHistory(messages);
    expect(history).toHaveLength(20);
    expect(history[0]).toEqual({ role: 'user', content: 'u5' });
    expect(history[19]).toEqual({ role: 'user', content: 'u24' });
  });

  it('keeps the tail within the char window but never drops the last one', () => {
    const big = 'x'.repeat(30_000);
    const history = buildHistory([
      msg({ text: 'old' }),
      msg({ text: big }),
    ]);
    expect(history).toEqual([{ role: 'user', content: big }]);
  });
});

describe('selection fallback', () => {
  const profiles = [{ id: 'p1' }, { id: 'p2' }];

  it('keeps a valid profile and model', () => {
    const selection: SelectionState = {
      profileId: 'p2',
      modelId: 'm-a',
      thinkingLevel: 'high',
    };
    expect(resolveSelectionFallback(selection, profiles)).toEqual(selection);
  });

  it('deleted profile falls back to first and clears the model', () => {
    const selection: SelectionState = {
      profileId: 'gone',
      modelId: 'm-a',
      thinkingLevel: 'low',
    };
    expect(resolveSelectionFallback(selection, profiles)).toEqual({
      profileId: 'p1',
      modelId: '',
      thinkingLevel: 'low',
    });
    expect(normalizeSelectionForPicker(selection, profiles)).toEqual(
      resolveSelectionFallback(selection, profiles),
    );
  });

  it('unset profile keeps a stored modelId', () => {
    const selection: SelectionState = {
      profileId: '',
      modelId: 'manual-model',
      thinkingLevel: 'off',
    };
    expect(resolveSelectionFallback(selection, profiles)).toEqual({
      profileId: 'p1',
      modelId: 'manual-model',
      thinkingLevel: 'off',
    });
  });
});

describe('misc helpers', () => {
  it('shortModelName strips the provider prefix', () => {
    expect(shortModelName('openai/gpt-5')).toBe('gpt-5');
    expect(shortModelName('gpt-5')).toBe('gpt-5');
    expect(shortModelName('')).toBe('未选择模型');
  });

  it('upsertSession keeps updatedAt descending order', () => {
    const sorted = upsertSession(
      upsertSession([], {
        id: 'a',
        title: 'A',
        profileId: 'p',
        modelId: 'm',
        thinkingLevel: 'low',
        createdAt: 1,
        updatedAt: 10,
      }),
      {
        id: 'b',
        title: 'B',
        profileId: 'p',
        modelId: 'm',
        thinkingLevel: 'low',
        createdAt: 2,
        updatedAt: 20,
      },
    );
    expect(sorted.map((s) => s.id)).toEqual(['b', 'a']);
  });

  it('normalizeErrorMessage truncates and falls back', () => {
    expect(normalizeErrorMessage(new Error('boom'))).toBe('boom');
    expect(normalizeErrorMessage(undefined)).toBe('生成失败，请重试');
    expect(normalizeErrorMessage('x'.repeat(400))).toHaveLength(301);
  });

  it('formatSessionListTime renders today/yesterday/date', () => {
    const now = new Date(2026, 11, 24, 15, 30).getTime();
    expect(formatSessionListTime(new Date(2026, 11, 24, 9, 5).getTime(), now)).toBe('09:05');
    expect(formatSessionListTime(new Date(2026, 11, 23, 9, 5).getTime(), now)).toBe('昨天');
    expect(formatSessionListTime(new Date(2026, 11, 1, 9, 5).getTime(), now)).toBe('12月1日');
  });

  it('formatSessionListTime handles the year boundary and midnight', () => {
    const now = new Date(2027, 0, 1, 0, 30).getTime();
    expect(
      formatSessionListTime(new Date(2026, 11, 31, 23, 59).getTime(), now),
    ).toBe('昨天');
    expect(
      formatSessionListTime(new Date(2027, 0, 1, 0, 5).getTime(), now),
    ).toBe('00:05');
    expect(
      formatSessionListTime(new Date(2026, 0, 2, 12, 0).getTime(), now),
    ).toBe('1月2日');
  });

  it('thinking levels all have labels and picker tips', () => {
    expect(THINKING_LEVELS).toEqual(['off', 'low', 'medium', 'high', 'max']);
    for (const level of THINKING_LEVELS) {
      expect(THINKING_LABELS[level]).not.toBe('');
      expect(THINKING_TIPS[level].length).toBeGreaterThan(10);
      expect(isThinkingLevel(level)).toBe(true);
    }
    expect(isThinkingLevel('xhigh')).toBe(false);
    expect(isThinkingLevel('')).toBe(false);
    expect(isThinkingLevel(null)).toBe(false);
    expect(isThinkingLevel(3)).toBe(false);
  });

  it('createId is deterministic for fixed inputs and varies with entropy', () => {
    expect(createId('session', 0, 0)).toBe('session-0-0');
    expect(createId('session', 36, 0.5)).toBe(createId('session', 36, 0.5));
    expect(createId('session', 36, 0.5)).not.toBe(createId('session', 36, 0.6));
    expect(createId('msg')).toMatch(/^msg-[0-9a-z]+-[0-9a-z]+$/);
  });

  it('profile helpers handle empty and edge inputs', () => {
    expect(firstProfileId([])).toBe('');
    expect(firstProfileId([{ id: 'p1' }, { id: 'p2' }])).toBe('p1');
    expect(isProfileAvailable('p1', [{ id: 'p1' }])).toBe(true);
    expect(isProfileAvailable('p1', [])).toBe(false);
    expect(shortModelName('vendor/')).toBe('vendor/');
    expect(shortModelName('/gpt-5')).toBe('gpt-5');
    expect(shortModelName('a/b/c')).toBe('c');
    expect(shortModelName('gpt-5')).toBe('gpt-5');
  });

  it('normalizeErrorMessage never leaks blank or non-string errors', () => {
    expect(normalizeErrorMessage(new Error('   '))).toBe('生成失败，请重试');
    expect(normalizeErrorMessage({ message: 'obj' })).toBe('生成失败，请重试');
    expect(normalizeErrorMessage(42)).toBe('生成失败，请重试');
    expect(normalizeErrorMessage(null)).toBe('生成失败，请重试');
    expect(normalizeErrorMessage('x'.repeat(20), 5)).toBe('xxxxx…');
    expect(normalizeErrorMessage('短', 300)).toBe('短');
  });
});

describe('auto-retry delay', () => {
  it('escalates 1s/2s/4s and caps at the maximum', () => {
    expect(MAX_AUTO_RETRIES).toBe(3);
    expect(AUTO_RETRY_BASE_DELAY_MS).toBe(1000);
    expect(AUTO_RETRY_MAX_DELAY_MS).toBe(8000);
    expect(getAutoRetryDelayMs(1)).toBe(1000);
    expect(getAutoRetryDelayMs(2)).toBe(2000);
    expect(getAutoRetryDelayMs(3)).toBe(4000);
    expect(getAutoRetryDelayMs(4)).toBe(8000);
    expect(getAutoRetryDelayMs(10)).toBe(8000);
  });

  it('treats zero/negative/fractional retry numbers as the first retry', () => {
    expect(getAutoRetryDelayMs(0)).toBe(1000);
    expect(getAutoRetryDelayMs(-2)).toBe(1000);
    expect(getAutoRetryDelayMs(1.9)).toBe(1000);
    expect(getAutoRetryDelayMs(2.5)).toBe(2000);
  });
});

describe('isRetryableError', () => {
  it('retries transient network/stream failures', () => {
    expect(isRetryableError(new TypeError('Network request failed'))).toBe(true);
    expect(isRetryableError(new Error('socket hang up'))).toBe(true);
    expect(isRetryableError(new Error('fetch failed'))).toBe(true);
    expect(
      isRetryableError(
        Object.assign(new Error('stream broke'), { code: 'stream_error' }),
      ),
    ).toBe(true);
  });

  it('retries retryable HTTP statuses from the status field or message', () => {
    for (const status of [408, 409, 425, 429, 500, 502, 503]) {
      expect(
        isRetryableError(Object.assign(new Error('x'), { status })),
      ).toBe(true);
      expect(
        isRetryableError(
          new Error(`Gateway request failed with HTTP ${status}: body`),
        ),
      ).toBe(true);
    }
  });

  it('does not retry deterministic 4xx failures', () => {
    for (const status of [400, 401, 403, 404, 422]) {
      expect(
        isRetryableError(Object.assign(new Error('x'), { status })),
      ).toBe(false);
      expect(
        isRetryableError(
          new Error(`Gateway request failed with HTTP ${status}: body`),
        ),
      ).toBe(false);
    }
  });

  it('does not retry missing-key, unknown-profile, auth or abort errors', () => {
    expect(
      isRetryableError(
        Object.assign(new Error('API key missing'), {
          code: 'missing_api_key',
        }),
      ),
    ).toBe(false);
    expect(
      isRetryableError(
        Object.assign(new Error('aborted'), { code: 'aborted' }),
      ),
    ).toBe(false);
    expect(isRetryableError(new Error('API key missing for gateway'))).toBe(
      false,
    );
    expect(isRetryableError(new Error('Gateway profile not found: p1'))).toBe(
      false,
    );
    expect(isRetryableError(new Error('No gateway profile configured'))).toBe(
      false,
    );
    expect(isRetryableError(new Error('401 Unauthorized'))).toBe(false);
    const abort = new Error('The operation was aborted');
    abort.name = 'AbortError';
    expect(isRetryableError(abort)).toBe(false);
  });
});

describe('message presentation decisions', () => {
  it('builds meta parts for assistant messages only', () => {
    expect(buildMessageMeta(msg({ role: 'user' }))).toEqual([]);
    expect(
      buildMessageMeta(
        msg({
          role: 'assistant',
          status: 'done',
          modelId: 'deepseek/deepseek-v4',
          thinkingLevel: 'high',
        }),
      ),
    ).toEqual(['deepseek-v4', '高', '已完成']);
    expect(
      buildMessageMeta(msg({ role: 'assistant', status: 'streaming' })),
    ).toEqual(['生成中']);
  });

  it('includes the retry count in meta only when retries happened', () => {
    expect(
      buildMessageMeta(
        msg({ role: 'assistant', status: 'error', retryCount: 3 }),
      ),
    ).toEqual(['失败', '重试 3 次']);
    expect(
      buildMessageMeta(
        msg({ role: 'assistant', status: 'error', retryCount: 0 }),
      ),
    ).toEqual(['失败']);
    expect(MESSAGE_STATUS_LABELS.aborted).toBe('已停止');
  });

  it('renders no bubble for an empty failed/stopped reply', () => {
    expect(
      shouldRenderMessageBubble(
        msg({ role: 'assistant', status: 'error', text: '' }),
      ),
    ).toBe(false);
    expect(
      shouldRenderMessageBubble(
        msg({ role: 'assistant', status: 'aborted', text: '' }),
      ),
    ).toBe(false);
  });

  it('keeps the bubble when a failed reply has partial content', () => {
    expect(
      shouldRenderMessageBubble(
        msg({ role: 'assistant', status: 'error', text: '半截回答' }),
      ),
    ).toBe(true);
    expect(
      shouldRenderMessageBubble(
        msg({
          role: 'assistant',
          status: 'aborted',
          text: '',
          reasoning: '思考了一半',
        }),
      ),
    ).toBe(true);
  });

  it('always renders user, streaming and done bubbles', () => {
    expect(shouldRenderMessageBubble(msg({ role: 'user', text: '' }))).toBe(
      true,
    );
    expect(
      shouldRenderMessageBubble(
        msg({ role: 'assistant', status: 'streaming', text: '' }),
      ),
    ).toBe(true);
    expect(
      shouldRenderMessageBubble(
        msg({ role: 'assistant', status: 'done', text: '' }),
      ),
    ).toBe(true);
  });

  it('shows retry beside the user message only, with a target and handler', () => {
    const user = msg({ role: 'user' });
    const assistant = msg({ role: 'assistant', status: 'error' });
    expect(shouldShowRetryButton(user, assistant.id, true)).toBe(true);
    expect(shouldShowRetryButton(user, undefined, true)).toBe(false);
    expect(shouldShowRetryButton(user, '', true)).toBe(false);
    expect(shouldShowRetryButton(user, assistant.id, false)).toBe(false);
    // Never beside the assistant placeholder itself.
    expect(shouldShowRetryButton(assistant, assistant.id, true)).toBe(false);
  });
});

describe('retryTargetIdForMessage', () => {
  const user1 = msg({ role: 'user', text: 'q1' });
  const failed1 = msg({ role: 'assistant', status: 'error', text: '' });
  const user2 = msg({ role: 'user', text: 'q2' });
  const stopped2 = msg({ role: 'assistant', status: 'aborted', text: '' });
  const user3 = msg({ role: 'user', text: 'q3' });
  const done3 = msg({ role: 'assistant', status: 'done', text: 'a3' });
  const messages = [user1, failed1, user2, stopped2, user3, done3];

  it('returns the failed reply id for its user message', () => {
    expect(retryTargetIdForMessage(messages, user1.id)).toBe(failed1.id);
    expect(retryTargetIdForMessage(messages, user2.id)).toBe(stopped2.id);
  });

  it('returns undefined when the reply is done or missing', () => {
    expect(retryTargetIdForMessage(messages, user3.id)).toBeUndefined();
    expect(retryTargetIdForMessage(messages, done3.id)).toBeUndefined();
    expect(retryTargetIdForMessage(messages, 'no-such-id')).toBeUndefined();
    expect(retryTargetIdForMessage([user1], user1.id)).toBeUndefined();
  });

  it('returns undefined when the next message is not an assistant reply', () => {
    expect(
      retryTargetIdForMessage([user1, user2, failed1], user1.id),
    ).toBeUndefined();
  });

  it('keeps an older failed pair badged after later exchanges', () => {
    // WeChat-style persistence: user1's badge survives user2/user3.
    expect(retryTargetIdForMessage(messages, user1.id)).toBe(failed1.id);
  });
});

describe('resetMessageForRetry', () => {
  it('resets to a fresh streaming slate with the current selection', () => {
    const failed = msg({
      role: 'assistant',
      status: 'error',
      text: '半截',
      reasoning: '思考',
      error: 'boom',
      retryCount: 3,
      finishReason: 'stop',
      modelId: 'old-model',
      thinkingLevel: 'low',
    });
    const reset = resetMessageForRetry(failed, {
      profileId: 'p2',
      modelId: 'new-model',
      thinkingLevel: 'high',
    });
    expect(reset).toEqual({
      ...failed,
      text: '',
      reasoning: undefined,
      status: 'streaming',
      error: undefined,
      retryCount: undefined,
      finishReason: undefined,
      modelId: 'new-model',
      thinkingLevel: 'high',
    });
    // Identity fields survive the reset.
    expect(reset.id).toBe(failed.id);
    expect(reset.sessionId).toBe(failed.sessionId);
    expect(reset.createdAt).toBe(failed.createdAt);
  });
});
