import { describe, expect, it, vi } from 'vitest';

import type { StoredAttachment } from '@family-ai/plugin-sdk';

import {
  AUTO_RETRY_BASE_DELAY_MS,
  AUTO_RETRY_MAX_DELAY_MS,
  MAX_ATTACHMENTS_PER_MESSAGE,
  MAX_AUTO_RETRIES,
  MESSAGE_STATUS_LABELS,
  THINKING_LABELS,
  THINKING_LEVELS,
  THINKING_TIPS,
  appendDraftAttachment,
  buildHistory,
  buildHistoryWithAttachments,
  attachmentUri,
  buildMessageMeta,
  canSendChat,
  cleanGeneratedTitle,
  createId,
  filterModels,
  findPrecedingUserIndex,
  firstProfileId,
  formatSessionListTime,
  getAutoRetryDelayMs,
  isProfileAvailable,
  isRetryableError,
  imagePlaceholder,
  insertAtSelection,
  isThinkingLevel,
  makeTitle,
  messageImages,
  mergeSettings,
  normalizeErrorMessage,
  normalizeSelectionForPicker,
  resetMessageForRetry,
  resolveSelectionFallback,
  retryTargetIdForMessage,
  sendableImages,
  shortModelName,
  shouldRenderMessageBubble,
  shouldShowRetryButton,
  streamingLabelFor,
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

let attSeq = 0;
function att(partial?: Partial<StoredAttachment>): StoredAttachment {
  attSeq += 1;
  return {
    id: `att-${attSeq}`,
    kind: 'image',
    mime: 'image/jpeg',
    size: 100,
    localPath: `/attachments/image/${attSeq}.jpg`,
    hash: `hash-${attSeq}`,
    createdAt: seq,
    ...partial,
  };
}

describe('attachmentUri / messageImages / imagePlaceholder', () => {
  it('prefers thumbUri, then uri, then localPath', () => {
    expect(
      attachmentUri(att({ thumbUri: 'file:///t.jpg', uri: 'file:///f.jpg' })),
    ).toBe('file:///t.jpg');
    expect(attachmentUri(att({ uri: 'file:///f.jpg' }))).toBe('file:///f.jpg');
    expect(attachmentUri(att({ localPath: 'file:///only-path.jpg' }))).toBe(
      'file:///only-path.jpg',
    );
  });

  it('messageImages keeps only images, capped at the per-message limit', () => {
    const images = Array.from(
      { length: MAX_ATTACHMENTS_PER_MESSAGE + 2 },
      () => att(),
    );
    const mixed = msg({
      attachments: [
        att({ kind: 'file' }),
        ...images,
        att({ kind: 'video' }),
      ],
    });
    const result = messageImages(mixed);
    expect(result).toHaveLength(MAX_ATTACHMENTS_PER_MESSAGE);
    expect(result.every((a) => a.kind === 'image')).toBe(true);
    expect(messageImages(msg({}))).toEqual([]);
    expect(messageImages(msg({ attachments: [] }))).toEqual([]);
  });

  it('placeholder text counts a single image vs many', () => {
    expect(imagePlaceholder(1)).toBe('[图片]');
    expect(imagePlaceholder(3)).toBe('[图片 ×3]');
  });
});

describe('insertAtSelection', () => {
  it('inserts at the cursor and returns the new cursor', () => {
    // 😀 is a surrogate pair (length 2 in UTF-16 selection units).
    expect(insertAtSelection('你好', '😀', 1, 1)).toEqual({
      text: '你😀好',
      cursor: 3,
    });
    expect(insertAtSelection('ab', 'X', 2, 2)).toEqual({
      text: 'abX',
      cursor: 3,
    });
  });

  it('replaces a selected range', () => {
    expect(insertAtSelection('hello world', '你好', 6, 11)).toEqual({
      text: 'hello 你好',
      cursor: 8,
    });
  });

  it('clamps out-of-range selections to the text bounds', () => {
    expect(insertAtSelection('ab', 'X', -5, 99)).toEqual({
      text: 'X',
      cursor: 1,
    });
    expect(insertAtSelection('ab', 'X', 99, 99)).toEqual({
      text: 'abX',
      cursor: 3,
    });
    // Fractional indices floor (selection events can report floats).
    expect(insertAtSelection('abcd', 'X', 1.9, 2.9)).toEqual({
      text: 'aXcd',
      cursor: 2,
    });
  });
});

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

describe('buildHistoryWithAttachments', () => {
  const dataUrlFor = (attachment: StoredAttachment) =>
    `data:${attachment.mime};base64,${attachment.id}`;

  it('sends only the most recent image turn as image_url parts', async () => {
    const resolveDataUrl = vi.fn(async (attachment: StoredAttachment) =>
      dataUrlFor(attachment),
    );
    const oldImage = att();
    const newImages = [att(), att()];
    const history = await buildHistoryWithAttachments(
      [
        msg({ role: 'user', text: 'old', attachments: [oldImage] }),
        msg({ role: 'assistant', text: 'reply1', status: 'done' }),
        msg({ role: 'user', text: 'look', attachments: newImages }),
      ],
      '',
      resolveDataUrl,
    );
    expect(history).toEqual([
      { role: 'user', content: 'old\n[图片]' },
      { role: 'assistant', content: 'reply1' },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'look' },
          {
            type: 'image_url',
            image_url: { url: dataUrlFor(newImages[0]) },
          },
          {
            type: 'image_url',
            image_url: { url: dataUrlFor(newImages[1]) },
          },
        ],
      },
    ]);
    // Older image turns degrade to placeholders without touching storage.
    expect(resolveDataUrl).toHaveBeenCalledTimes(2);
    expect(resolveDataUrl).not.toHaveBeenCalledWith(oldImage);
  });

  it('reports per-image preparation progress in order', async () => {
    const onImageProgress = vi.fn();
    await buildHistoryWithAttachments(
      [msg({ text: '', attachments: [att(), att(), att()] })],
      '',
      async (attachment) => dataUrlFor(attachment),
      onImageProgress,
    );
    expect(onImageProgress.mock.calls).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
  });

  it('image-only last turn sends parts without a text part', async () => {
    const image = att();
    const history = await buildHistoryWithAttachments(
      [msg({ text: '', attachments: [image] })],
      '',
      async () => dataUrlFor(image),
    );
    expect(history).toEqual([
      {
        role: 'user',
        content: [{ type: 'image_url', image_url: { url: dataUrlFor(image) } }],
      },
    ]);
  });

  it('a failed image read degrades only that image and still advances progress', async () => {
    const images = [att(), att(), att()];
    const onImageProgress = vi.fn();
    const history = await buildHistoryWithAttachments(
      [msg({ text: 'q', attachments: images })],
      '',
      async (attachment) => {
        if (attachment.id === images[1].id) {
          throw new Error('gone');
        }
        return dataUrlFor(attachment);
      },
      onImageProgress,
    );
    expect(history).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'q' },
          {
            type: 'image_url',
            image_url: { url: dataUrlFor(images[0]) },
          },
          {
            type: 'image_url',
            image_url: { url: dataUrlFor(images[2]) },
          },
        ],
      },
    ]);
    expect(onImageProgress.mock.calls).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
  });

  it('all reads failing falls back to the placeholder text', async () => {
    const history = await buildHistoryWithAttachments(
      [msg({ text: '', attachments: [att(), att()] })],
      '',
      async () => {
        throw new Error('gone');
      },
    );
    expect(history).toEqual([{ role: 'user', content: '[图片 ×2]' }]);
  });

  it('without a resolver every image turn stays a placeholder', async () => {
    const history = await buildHistoryWithAttachments(
      [msg({ text: 'look', attachments: [att(), att()] })],
      '系统提示',
    );
    expect(history).toEqual([
      { role: 'system', content: '系统提示' },
      { role: 'user', content: 'look\n[图片 ×2]' },
    ]);
  });

  it('non-image attachments never reach the resolver', async () => {
    const resolveDataUrl = vi.fn(async (attachment: StoredAttachment) =>
      dataUrlFor(attachment),
    );
    const history = await buildHistoryWithAttachments(
      [
        msg({
          text: 'doc',
          attachments: [att({ kind: 'file', mime: 'application/pdf' })],
        }),
      ],
      '',
      resolveDataUrl,
    );
    expect(history).toEqual([{ role: 'user', content: 'doc' }]);
    expect(resolveDataUrl).not.toHaveBeenCalled();
  });

  it('send() flow: trailing streaming assistant does not steal the image turn', async () => {
    const image = att();
    const history = await buildHistoryWithAttachments(
      [
        msg({ text: '看图', attachments: [image] }),
        msg({ role: 'assistant', text: '', status: 'streaming' }),
      ],
      '',
      async () => dataUrlFor(image),
    );
    expect(history).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: '看图' },
          { type: 'image_url', image_url: { url: dataUrlFor(image) } },
        ],
      },
    ]);
  });

  it('image turn stays real when a later text-only turn follows', async () => {
    const image = att();
    const history = await buildHistoryWithAttachments(
      [
        msg({ text: '看图', attachments: [image] }),
        msg({ role: 'assistant', text: '好的', status: 'done' }),
        msg({ text: '谢谢' }),
      ],
      '',
      async () => dataUrlFor(image),
    );
    expect(history[0]).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: '看图' },
        { type: 'image_url', image_url: { url: dataUrlFor(image) } },
      ],
    });
    expect(history[2]).toEqual({ role: 'user', content: '谢谢' });
  });

  it('retry composition: sliced history makes the retried turn the last image turn', async () => {
    // useAiChat.retry slices to userIndex+1 before building history, so a
    // later image turn must not steal `lastImageIndex` from the retried one.
    const retriedImage = att();
    const laterImage = att();
    const sliced = [
      msg({ text: '旧图', attachments: [retriedImage] }),
    ];
    const history = await buildHistoryWithAttachments(
      sliced,
      '',
      async (attachment) => dataUrlFor(attachment),
    );
    expect(history).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: '旧图' },
          {
            type: 'image_url',
            image_url: { url: dataUrlFor(retriedImage) },
          },
        ],
      },
    ]);
    expect(laterImage).toBeDefined();
  });

  it('keeps the system prompt alongside real image parts', async () => {
    const image = att();
    const history = await buildHistoryWithAttachments(
      [msg({ text: 'q', attachments: [image] })],
      '系统提示',
      async () => dataUrlFor(image),
    );
    expect(history[0]).toEqual({ role: 'system', content: '系统提示' });
    expect(Array.isArray(history[1]?.content)).toBe(true);
    expect((history[1]?.content as unknown[])[0]).toEqual({
      type: 'text',
      text: 'q',
    });
  });

  it('all reads failing with text falls back to "text + placeholder" and counts progress', async () => {
    const onImageProgress = vi.fn();
    const history = await buildHistoryWithAttachments(
      [msg({ text: 'q', attachments: [att(), att()] })],
      '',
      async () => {
        throw 'gone';
      },
      onImageProgress,
    );
    expect(history).toEqual([{ role: 'user', content: 'q\n[图片 ×2]' }]);
    expect(onImageProgress.mock.calls).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });

  it('progress fires only for the real-parts turn, never for placeholders', async () => {
    const onImageProgress = vi.fn();
    await buildHistoryWithAttachments(
      [
        msg({ text: 'old', attachments: [att()] }),
        msg({ text: 'new', attachments: [att(), att()] }),
      ],
      '',
      async (attachment) => dataUrlFor(attachment),
      onImageProgress,
    );
    expect(onImageProgress.mock.calls).toEqual([
      [1, 2],
      [2, 2],
    ]);

    const silent = vi.fn();
    await buildHistoryWithAttachments(
      [msg({ text: 'q', attachments: [att()] })],
      '',
      undefined,
      silent,
    );
    expect(silent).not.toHaveBeenCalled();
  });

  it('caps the real-parts turn at the per-message image limit', async () => {
    const images = Array.from({ length: 6 }, () => att());
    const onImageProgress = vi.fn();
    await buildHistoryWithAttachments(
      [msg({ text: 'q', attachments: images })],
      '',
      async (attachment) => dataUrlFor(attachment),
      onImageProgress,
    );
    expect(onImageProgress.mock.calls).toEqual([
      [1, MAX_ATTACHMENTS_PER_MESSAGE],
      [2, MAX_ATTACHMENTS_PER_MESSAGE],
      [3, MAX_ATTACHMENTS_PER_MESSAGE],
      [4, MAX_ATTACHMENTS_PER_MESSAGE],
    ]);
    const failing = await buildHistoryWithAttachments(
      [msg({ text: 'q', attachments: images })],
      '',
      async () => {
        throw new Error('gone');
      },
    );
    expect(failing).toEqual([
      { role: 'user', content: `q\n[图片 ×${MAX_ATTACHMENTS_PER_MESSAGE}]` },
    ]);
  });

  it('mixed kinds in the last turn: only images resolve/count, order preserved', async () => {
    const first = att();
    const second = att();
    const onImageProgress = vi.fn();
    const history = await buildHistoryWithAttachments(
      [
        msg({
          text: 'q',
          attachments: [
            first,
            att({ kind: 'file', mime: 'application/pdf' }),
            second,
          ],
        }),
      ],
      '',
      async (attachment) => dataUrlFor(attachment),
      onImageProgress,
    );
    expect(history).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'q' },
          { type: 'image_url', image_url: { url: dataUrlFor(first) } },
          { type: 'image_url', image_url: { url: dataUrlFor(second) } },
        ],
      },
    ]);
    expect(onImageProgress.mock.calls).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });

  it('system-only input returns just the system entry', async () => {
    const onImageProgress = vi.fn();
    const history = await buildHistoryWithAttachments(
      [],
      '系统提示',
      async (attachment) => dataUrlFor(attachment),
      onImageProgress,
    );
    expect(history).toEqual([{ role: 'system', content: '系统提示' }]);
    expect(onImageProgress).not.toHaveBeenCalled();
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

describe('sendableImages / appendDraftAttachment', () => {
  it('sendableImages filters non-images and caps at the limit', () => {
    const images = Array.from({ length: 6 }, () => att());
    const result = sendableImages([
      att({ kind: 'file' }),
      ...images,
      att({ kind: 'video' }),
    ]);
    expect(result.map((a) => a.id)).toEqual(
      images.slice(0, MAX_ATTACHMENTS_PER_MESSAGE).map((a) => a.id),
    );
    expect(sendableImages([])).toEqual([]);
  });

  it('appendDraftAttachment appends, dedupes by id and caps with exceeded', () => {
    const [a, b, c, d, e] = [att(), att(), att(), att(), att()];
    let draft: StoredAttachment[] = [];
    for (const next of [a, b, c, d]) {
      const step = appendDraftAttachment(draft, next);
      draft = step.attachments;
      expect(step.exceeded).toBe(false);
    }
    expect(draft.map((x) => x.id)).toEqual([a.id, b.id, c.id, d.id]);

    // Duplicate id: unchanged content, no exceeded even at the cap.
    const dup = appendDraftAttachment(draft, a);
    expect(dup.exceeded).toBe(false);
    expect(dup.attachments.map((x) => x.id)).toEqual(draft.map((x) => x.id));

    // Fifth unique image: capped back to 4 and flagged.
    const over = appendDraftAttachment(draft, e);
    expect(over.exceeded).toBe(true);
    expect(over.attachments.map((x) => x.id)).toEqual(draft.map((x) => x.id));
  });
});

describe('streamingLabelFor', () => {
  const base = { text: '', reasoning: undefined, retryCount: undefined };

  it('image phases win over retry and thinking labels', () => {
    expect(
      streamingLabelFor(
        { ...base, retryCount: 2, reasoning: '想' },
        { phase: 'preparing', done: 1, total: 3 },
      ),
    ).toBe('正在准备图片 1/3…');
    expect(
      streamingLabelFor(
        { ...base, retryCount: 2 },
        { phase: 'uploading', done: 3, total: 3 },
      ),
    ).toBe('正在上传图片…');
  });

  it('retry label beats thinking, zero/undefined falls through', () => {
    expect(
      streamingLabelFor({ ...base, retryCount: 1, reasoning: '想' }, null),
    ).toBe('网络不稳定，正在重试（第 1 次）…');
    expect(streamingLabelFor({ ...base, retryCount: 0 }, null)).toBe('生成中…');
    expect(streamingLabelFor(base, undefined)).toBe('生成中…');
  });

  it('thinking only while reasoning exists without text', () => {
    expect(streamingLabelFor({ ...base, reasoning: '想' }, null)).toBe('思考中…');
    expect(
      streamingLabelFor({ ...base, reasoning: '想', text: '答' }, null),
    ).toBe('生成中…');
  });
});

describe('filterModels', () => {
  const models = [
    { id: 'vendor/GPT-4o', ownedBy: 'openai' },
    { id: 'claude-3-5', ownedBy: 'anthropic' },
    { id: 'gpt-4o-mini' },
  ];

  it('blank keyword returns the same array reference', () => {
    expect(filterModels(models, '')).toBe(models);
    expect(filterModels(models, '   ')).toBe(models);
  });

  it('matches model id case-insensitively, never ownedBy', () => {
    expect(filterModels(models, 'GPT').map((m) => m.id)).toEqual([
      'vendor/GPT-4o',
      'gpt-4o-mini',
    ]);
    expect(filterModels(models, 'anthropic')).toEqual([]);
    expect(filterModels(models, 'nope')).toEqual([]);
  });
});

describe('canSendChat', () => {
  const ok = {
    permissionDenied: false,
    text: '你好',
    attachmentCount: 0,
    profileId: 'p1',
    modelId: 'm1',
    sending: false,
    pickInProgress: false,
  };

  it('accepts text or attachments with profile+model selected', () => {
    expect(canSendChat(ok)).toBe(true);
    expect(canSendChat({ ...ok, text: '', attachmentCount: 1 })).toBe(true);
  });

  it('each conjunct gates sending', () => {
    expect(canSendChat({ ...ok, permissionDenied: true })).toBe(false);
    expect(canSendChat({ ...ok, text: '  ', attachmentCount: 0 })).toBe(false);
    expect(canSendChat({ ...ok, profileId: '' })).toBe(false);
    expect(canSendChat({ ...ok, modelId: '' })).toBe(false);
    expect(canSendChat({ ...ok, sending: true })).toBe(false);
    expect(canSendChat({ ...ok, pickInProgress: true })).toBe(false);
  });
});

describe('findPrecedingUserIndex', () => {
  const messages = [
    msg({ role: 'user', text: 'q1' }),
    msg({ role: 'assistant', text: 'a1', status: 'done' }),
    msg({ role: 'user', text: 'q2' }),
    msg({ role: 'assistant', text: '', status: 'error' }),
  ];

  it('finds the nearest preceding user message', () => {
    expect(findPrecedingUserIndex(messages, 3)).toBe(2);
    expect(findPrecedingUserIndex(messages, 1)).toBe(0);
    expect(findPrecedingUserIndex(messages, 2)).toBe(0);
  });

  it('returns -1 when there is no preceding user', () => {
    expect(findPrecedingUserIndex(messages, 0)).toBe(-1);
    expect(
      findPrecedingUserIndex(
        [msg({ role: 'assistant', text: 'a', status: 'done' })],
        1,
      ),
    ).toBe(-1);
    expect(findPrecedingUserIndex([], 0)).toBe(-1);
  });
});

describe('domain residual pins', () => {
  it('imagePlaceholder counts 0/2 like 1', () => {
    expect(imagePlaceholder(0)).toBe('[图片]');
    expect(imagePlaceholder(2)).toBe('[图片 ×2]');
  });

  it('attachmentUri empty strings win over fallbacks (nullish only)', () => {
    expect(
      attachmentUri(att({ thumbUri: '', uri: 'file:///f.jpg' })),
    ).toBe('');
    expect(attachmentUri(att({ uri: '', localPath: 'file:///p.jpg' }))).toBe(
      '',
    );
  });

  it('insertAtSelection inverted range clamps end up to start', () => {
    expect(insertAtSelection('abcd', 'X', 3, 1)).toEqual({
      text: 'abcXd',
      cursor: 4,
    });
    expect(insertAtSelection('abc', '', 1, 3)).toEqual({
      text: 'a',
      cursor: 1,
    });
    expect(insertAtSelection('', '😀', 0, 0)).toEqual({
      text: '😀',
      cursor: 2,
    });
  });

  it('isRetryableError string and precedence rows', () => {
    expect(isRetryableError('Gateway request failed with HTTP 503')).toBe(true);
    expect(isRetryableError({ status: 503 })).toBe(true);
    expect(isRetryableError({ status: '503' })).toBe(true);
    const abortWithStatus = Object.assign(new Error('x'), { status: 500 });
    abortWithStatus.name = 'AbortError';
    expect(isRetryableError(abortWithStatus)).toBe(false);
    expect(
      isRetryableError(new Error('Gateway request failed with HTTP 200')),
    ).toBe(false);
  });

  it('selection fallback with no profiles empties profile and maybe model', () => {
    expect(
      resolveSelectionFallback(
        { profileId: 'gone', modelId: 'm1', thinkingLevel: 'low' },
        [],
      ),
    ).toEqual({ profileId: '', modelId: '', thinkingLevel: 'low' });
    expect(
      resolveSelectionFallback(
        { profileId: '', modelId: 'm1', thinkingLevel: 'low' },
        [],
      ),
    ).toEqual({ profileId: '', modelId: 'm1', thinkingLevel: 'low' });
  });

  it('upsertSession breaks updatedAt ties by createdAt desc', () => {
    const older = {
      id: 'old',
      title: 't',
      profileId: 'p',
      modelId: 'm',
      thinkingLevel: 'low' as const,
      createdAt: 1,
      updatedAt: 5,
    };
    const newer = { ...older, id: 'new', createdAt: 9 };
    expect(upsertSession([older], newer).map((s) => s.id)).toEqual([
      'new',
      'old',
    ]);
    expect(upsertSession([newer], older).map((s) => s.id)).toEqual([
      'new',
      'old',
    ]);
  });

  it('status labels cover all four states', () => {
    expect(MESSAGE_STATUS_LABELS).toEqual({
      streaming: '生成中',
      done: '已完成',
      error: '失败',
      aborted: '已停止',
    });
  });
});
