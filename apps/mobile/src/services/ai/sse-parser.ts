import { ParsedStreamDelta } from './types';

export const SSE_DONE = '[DONE]';

/**
 * Incremental Server-Sent Events parser. Feed arbitrary text chunks via
 * push(); complete `data:` payloads are returned. Handles lines split
 * across chunks, CRLF, comments, and multi-line data fields.
 */
export class SseParser {
  private buffer = '';
  private dataLines: string[] = [];

  push(chunk: string): string[] {
    this.buffer += chunk;
    const payloads: string[] = [];
    let boundary = this.indexOfLineBoundary();
    while (boundary !== -1) {
      const line = this.buffer.slice(0, boundary.index);
      this.buffer = this.buffer.slice(boundary.index + boundary.length);
      const payload = this.consumeLine(line);
      if (payload !== null) {
        payloads.push(payload);
      }
      boundary = this.indexOfLineBoundary();
    }
    return payloads;
  }

  flush(): string[] {
    const payloads: string[] = [];
    if (this.buffer.length > 0) {
      const payload = this.consumeLine(this.buffer);
      this.buffer = '';
      if (payload !== null) {
        payloads.push(payload);
      }
    }
    if (this.dataLines.length > 0) {
      payloads.push(this.dataLines.join('\n'));
      this.dataLines = [];
    }
    return payloads;
  }

  private indexOfLineBoundary(): { index: number; length: number } | -1 {
    const lf = this.buffer.indexOf('\n');
    if (lf === -1) {
      return -1;
    }
    return this.buffer[lf - 1] === '\r'
      ? { index: lf - 1, length: 2 }
      : { index: lf, length: 1 };
  }

  /** Returns a completed event payload when the line ends an event. */
  private consumeLine(line: string): string | null {
    if (line === '') {
      if (this.dataLines.length === 0) {
        return null;
      }
      const payload = this.dataLines.join('\n');
      this.dataLines = [];
      return payload;
    }
    if (line.startsWith(':')) {
      return null;
    }
    if (line.startsWith('data:')) {
      let value = line.slice('data:'.length);
      if (value.startsWith(' ')) {
        value = value.slice(1);
      }
      this.dataLines.push(value);
    }
    return null;
  }
}

function deltaText(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    const parts = value
      .map((part) => {
        if (part && typeof part === 'object') {
          const text = (part as { text?: unknown }).text;
          return typeof text === 'string' ? text : '';
        }
        return '';
      })
      .join('');
    return parts.length > 0 ? parts : undefined;
  }
  return undefined;
}

/** Parse one SSE data payload from an OpenAI-compatible stream. */
export function parseStreamPayload(payload: string): ParsedStreamDelta {
  if (payload.trim() === SSE_DONE) {
    return { done: true };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload) as unknown;
  } catch {
    return { error: `Invalid SSE JSON payload: ${payload.slice(0, 200)}` };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { error: 'Invalid SSE JSON payload: expected an object' };
  }
  const root = parsed as Record<string, unknown>;
  if (root.error && typeof root.error === 'object') {
    const message = (root.error as { message?: unknown }).message;
    return {
      error:
        typeof message === 'string' ? message : 'Gateway returned an error',
    };
  }
  if (typeof root.error === 'string') {
    return { error: root.error };
  }

  const choices = Array.isArray(root.choices) ? root.choices : [];
  const first =
    choices[0] && typeof choices[0] === 'object'
      ? (choices[0] as Record<string, unknown>)
      : {};
  const delta =
    first.delta && typeof first.delta === 'object'
      ? (first.delta as Record<string, unknown>)
      : first.message && typeof first.message === 'object'
        ? (first.message as Record<string, unknown>)
        : {};

  const content = deltaText(delta.content);
  const reasoning =
    deltaText(delta.reasoning_content) ?? deltaText(delta.reasoning);
  const finishReason =
    typeof first.finish_reason === 'string' ? first.finish_reason : undefined;
  const model = typeof root.model === 'string' ? root.model : undefined;

  return {
    ...(content !== undefined ? { content } : {}),
    ...(reasoning !== undefined ? { reasoning } : {}),
    ...(finishReason !== undefined ? { finishReason } : {}),
    ...(model !== undefined ? { model } : {}),
  };
}
