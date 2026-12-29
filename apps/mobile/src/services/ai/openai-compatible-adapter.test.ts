import type { GatewayProfile } from '@family-ai/plugin-sdk';
import { describe, expect, it } from 'vitest';

import {
  OpenAICompatibleAdapter,
  joinGatewayUrl,
} from './openai-compatible-adapter';

const PROFILE: GatewayProfile = {
  id: 'gw-1',
  name: 'Test',
  baseUrl: 'https://gateway.example.com',
  apiKeyRef: 'gateway_gw-1',
};

describe('joinGatewayUrl', () => {
  it('appends /v1 for bare hosts (with or without trailing slash)', () => {
    expect(joinGatewayUrl('https://h.example', 'models')).toBe(
      'https://h.example/v1/models',
    );
    expect(joinGatewayUrl('https://h.example///', 'chatCompletions')).toBe(
      'https://h.example/v1/chat/completions',
    );
  });

  it('appends the suffix directly to a /v1 base', () => {
    expect(joinGatewayUrl('https://h.example/v1', 'models')).toBe(
      'https://h.example/v1/models',
    );
    expect(joinGatewayUrl('https://h.example/v1/', 'chatCompletions')).toBe(
      'https://h.example/v1/chat/completions',
    );
  });

  it('keeps already-complete endpoint URLs as-is', () => {
    expect(joinGatewayUrl('https://h.example/v1/models', 'models')).toBe(
      'https://h.example/v1/models',
    );
    expect(
      joinGatewayUrl('https://h.example/v1/chat/completions', 'chatCompletions'),
    ).toBe('https://h.example/v1/chat/completions');
    expect(joinGatewayUrl('https://h.example/custom/models/', 'models')).toBe(
      'https://h.example/custom/models',
    );
  });

  it('does not mistake other paths for the version prefix', () => {
    expect(joinGatewayUrl('https://h.example/api', 'models')).toBe(
      'https://h.example/api/v1/models',
    );
    // A models URL requested as chat still gains the chat suffix under /v1.
    expect(joinGatewayUrl('https://h.example/v1/models', 'chatCompletions')).toBe(
      'https://h.example/v1/models/v1/chat/completions',
    );
  });
});

describe('OpenAICompatibleAdapter.buildModelsRequest', () => {
  const adapter = new OpenAICompatibleAdapter();

  it('builds an authorized GET request', () => {
    const spec = adapter.buildModelsRequest(PROFILE, 'sk-secret');
    expect(spec.url).toBe('https://gateway.example.com/v1/models');
    expect(spec.init.method).toBe('GET');
    expect(spec.init.headers.Authorization).toBe('Bearer sk-secret');
    expect(spec.init.body).toBeUndefined();
  });

  it('merges custom headers over the authorization header', () => {
    const spec = adapter.buildModelsRequest(
      { ...PROFILE, customHeaders: { 'X-Org': 'acme' } },
      'sk-secret',
    );
    expect(spec.init.headers).toEqual({
      Authorization: 'Bearer sk-secret',
      'X-Org': 'acme',
    });
  });
});

describe('OpenAICompatibleAdapter.buildChatRequest', () => {
  const adapter = new OpenAICompatibleAdapter();

  function bodyOf(spec: ReturnType<OpenAICompatibleAdapter['buildChatRequest']>) {
    return JSON.parse(spec.init.body ?? '{}') as Record<string, unknown>;
  }

  it('serializes model, messages and streaming flag to the chat endpoint', () => {
    const spec = adapter.buildChatRequest(PROFILE, 'sk-secret', {
      model: 'gpt-x',
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'hi' },
      ],
    });
    expect(spec.url).toBe('https://gateway.example.com/v1/chat/completions');
    expect(spec.init.method).toBe('POST');
    expect(spec.init.headers['Content-Type']).toBe('application/json');
    expect(bodyOf(spec)).toMatchObject({
      model: 'gpt-x',
      stream: true,
      messages: [
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'hi' },
      ],
    });
    expect(spec.init.signal).toBeUndefined();
  });

  it('passes multimodal content parts through untouched', () => {
    const spec = adapter.buildChatRequest(PROFILE, 'k', {
      model: 'm',
      messages: [
        {
          role: 'user',
          content: [{ type: 'text', text: '看图' }],
        },
      ],
    });
    expect(bodyOf(spec).messages).toEqual([
      { role: 'user', content: [{ type: 'text', text: '看图' }] },
    ]);
  });

  it('maps thinking levels and omits reasoning when off', () => {
    const high = adapter.buildChatRequest(PROFILE, 'k', {
      model: 'm',
      messages: [],
      thinkingLevel: 'high',
    });
    expect(bodyOf(high).reasoning_effort).toBe('high');

    const off = adapter.buildChatRequest(PROFILE, 'k', {
      model: 'm',
      messages: [],
      thinkingLevel: 'off',
    });
    expect(bodyOf(off)).not.toHaveProperty('reasoning_effort');
  });

  it('includes temperature only when provided (0 is kept)', () => {
    const withTemp = adapter.buildChatRequest(PROFILE, 'k', {
      model: 'm',
      messages: [],
      temperature: 0,
    });
    expect(bodyOf(withTemp).temperature).toBe(0);

    const without = adapter.buildChatRequest(PROFILE, 'k', {
      model: 'm',
      messages: [],
    });
    expect(bodyOf(without)).not.toHaveProperty('temperature');
  });

  it('forwards the abort signal when supplied', () => {
    const controller = new AbortController();
    const spec = adapter.buildChatRequest(PROFILE, 'k', {
      model: 'm',
      messages: [],
      signal: controller.signal,
    });
    expect(spec.init.signal).toBe(controller.signal);
  });
});

describe('OpenAICompatibleAdapter.parseStreamPayload', () => {
  it('delegates to the shared SSE payload parser', () => {
    const adapter = new OpenAICompatibleAdapter();
    expect(adapter.parseStreamPayload('[DONE]')).toEqual({ done: true });
    expect(
      adapter.parseStreamPayload(
        JSON.stringify({ choices: [{ delta: { content: 'hi' } }] }),
      ),
    ).toEqual({ content: 'hi' });
  });
});
