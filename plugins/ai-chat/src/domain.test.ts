import { describe, expect, it } from 'vitest';

import {
  THINKING_LABELS,
  THINKING_LEVELS,
  THINKING_TIPS,
  buildHistory,
  cleanGeneratedTitle,
  createId,
  firstProfileId,
  formatSessionListTime,
  isProfileAvailable,
  isThinkingLevel,
  makeTitle,
  mergeSettings,
  normalizeErrorMessage,
  normalizeSelectionForPicker,
  resolveSelectionFallback,
  shortModelName,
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
