import { describe, expect, it } from 'vitest';

import { SseParser, parseStreamPayload } from './sse-parser';

describe('parseStreamPayload', () => {
  it('recognizes the [DONE] sentinel', () => {
    expect(parseStreamPayload('[DONE]')).toEqual({ done: true });
    expect(parseStreamPayload('  [DONE]\n')).toEqual({ done: true });
  });

  it('extracts content deltas', () => {
    const delta = parseStreamPayload(
      JSON.stringify({ choices: [{ delta: { content: '你好' } }] }),
    );
    expect(delta).toEqual({ content: '你好' });
  });

  it('extracts reasoning_content separately from content', () => {
    const delta = parseStreamPayload(
      JSON.stringify({
        model: 'deepseek-r1',
        choices: [
          {
            delta: { reasoning_content: '先想想', content: '答案' },
            finish_reason: 'stop',
          },
        ],
      }),
    );
    expect(delta).toEqual({
      content: '答案',
      reasoning: '先想想',
      finishReason: 'stop',
      model: 'deepseek-r1',
    });
  });

  it('joins array content parts', () => {
    const delta = parseStreamPayload(
      JSON.stringify({
        choices: [{ delta: { content: [{ text: 'a' }, { text: 'b' }] } }],
      }),
    );
    expect(delta.content).toBe('ab');
  });

  it('surfaces gateway errors', () => {
    expect(
      parseStreamPayload(JSON.stringify({ error: { message: 'boom' } })).error,
    ).toBe('boom');
    expect(parseStreamPayload(JSON.stringify({ error: 'bad' })).error).toBe('bad');
  });

  it('reports invalid JSON as an error', () => {
    expect(parseStreamPayload('not json').error).toContain('Invalid SSE JSON');
    expect(parseStreamPayload('42').error).toContain('expected an object');
  });
});

describe('SseParser', () => {
  it('emits a payload only on the blank-line event boundary', () => {
    const parser = new SseParser();
    expect(parser.push('data: {"a":1}\n')).toEqual([]);
    expect(parser.push('\n')).toEqual(['{"a":1}']);
  });

  it('handles payloads split across chunks and CRLF', () => {
    const parser = new SseParser();
    expect(parser.push('data: {"a"')).toEqual([]);
    expect(parser.push(':1}\r\n\r\n')).toEqual(['{"a":1}']);
  });

  it('ignores comment lines and joins multi-line data', () => {
    const parser = new SseParser();
    const out = parser.push(': ping\ndata: line1\ndata: line2\n\n');
    expect(out).toEqual(['line1\nline2']);
  });

  it('flush returns buffered leftovers', () => {
    const parser = new SseParser();
    parser.push('data: tail');
    expect(parser.flush()).toEqual(['tail']);
  });
});
