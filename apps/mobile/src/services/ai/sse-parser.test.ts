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

describe('parseStreamPayload residual branches', () => {
  it('falls back to delta.reasoning when reasoning_content is absent', () => {
    expect(
      parseStreamPayload(
        '{"choices":[{"delta":{"reasoning":"r","content":"c"}}]}',
      ),
    ).toEqual({ content: 'c', reasoning: 'r' });
  });

  it('empty reasoning_content string does not fall back (present key)', () => {
    expect(
      parseStreamPayload(
        '{"choices":[{"delta":{"reasoning_content":"","reasoning":"fb"}}]}',
      ),
    ).toEqual({ reasoning: '' });
  });

  it('message-shaped choice deltas are parsed when delta is absent', () => {
    expect(
      parseStreamPayload(
        '{"choices":[{"message":{"content":"hi","reasoning":"r"}}]}',
      ),
    ).toEqual({ content: 'hi', reasoning: 'r' });
  });

  it('delta wins over message when both are present', () => {
    expect(
      parseStreamPayload(
        '{"choices":[{"delta":{},"message":{"content":"ignored"}}]}',
      ),
    ).toEqual({});
  });

  it('array content joins text parts and skips junk parts', () => {
    const payload = JSON.stringify({
      choices: [
        {
          delta: {
            content: [{ text: 'a' }, null, 'str', { text: 2 }, {}, { text: 'b' }],
          },
        },
      ],
    });
    expect(parseStreamPayload(payload)).toEqual({ content: 'ab' });
  });

  it('empty-string content stays present; empty array content is omitted', () => {
    expect(
      parseStreamPayload('{"choices":[{"delta":{"content":""}}]}'),
    ).toEqual({ content: '' });
    expect(
      parseStreamPayload('{"choices":[{"delta":{"content":[]}}]}'),
    ).toEqual({});
  });

  it('error object without a string message uses the generic message', () => {
    expect(parseStreamPayload('{"error":{"message":42}}')).toEqual({
      error: 'Gateway returned an error',
    });
    expect(
      parseStreamPayload('{"error":{"code":"x"},"choices":[]}'),
    ).toEqual({ error: 'Gateway returned an error' });
  });

  it('null error falls through to normal delta parsing', () => {
    expect(
      parseStreamPayload(
        '{"error":null,"choices":[{"delta":{"content":"ok"}}]}',
      ),
    ).toEqual({ content: 'ok' });
  });

  it('non-object roots and malformed choices yield errors or empty deltas', () => {
    expect(parseStreamPayload('null')).toEqual({
      error: 'Invalid SSE JSON payload: expected an object',
    });
    expect(parseStreamPayload('[1,2]')).toEqual({});
    expect(parseStreamPayload('{"choices":"nope"}')).toEqual({});
    expect(parseStreamPayload('{"choices":[null,"x"]}')).toEqual({});
  });

  it('only the first choice is used; non-string finish_reason/model omitted', () => {
    expect(
      parseStreamPayload(
        '{"model":42,"choices":[{"delta":{"content":"a"},"finish_reason":42},{"delta":{"content":"b"}}]}',
      ),
    ).toEqual({ content: 'a' });
  });
});

describe('SseParser residual mechanics', () => {
  it('strips exactly one leading space after data:', () => {
    const parser = new SseParser();
    expect(parser.push('data:  double\n\n')).toEqual([' double']);
    expect(parser.push('data:no-space\n\n')).toEqual(['no-space']);
  });

  it('ignores non-data fields within an event', () => {
    const parser = new SseParser();
    expect(parser.push('event: msg\nid: 7\ndata: x\nretry: 100\n\n')).toEqual([
      'x',
    ]);
  });

  it('blank lines with no pending data emit nothing', () => {
    const parser = new SseParser();
    expect(parser.push('\n\n')).toEqual([]);
    expect(parser.flush()).toEqual([]);
  });

  it('CRLF split between chunks still boundaries correctly', () => {
    const parser = new SseParser();
    expect(parser.push('data: x\r')).toEqual([]);
    expect(parser.push('\n\n')).toEqual(['x']);
  });

  it('two events in one push emit in order; flush joins pending data lines', () => {
    const parser = new SseParser();
    expect(parser.push('data: a\n\ndata: b\n\n')).toEqual(['a', 'b']);

    const pending = new SseParser();
    expect(pending.push('data: a\ndata: b\n')).toEqual([]);
    expect(pending.flush()).toEqual(['a\nb']);
    expect(pending.flush()).toEqual([]);
  });
});
