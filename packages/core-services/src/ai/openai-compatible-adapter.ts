import type { GatewayProfile } from '@family-ai/plugin-sdk';
import { parseStreamPayload } from './sse-parser';
import { mapThinkingToOpenAIParams } from './thinking';
import {
  ChatMessageInput,
  ParsedStreamDelta,
  StreamChatInput,
} from './types';

export interface GatewayRequestSpec {
  url: string;
  init: {
    method: string;
    headers: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  };
}

/**
 * Normalizes a user-supplied base URL:
 * - `https://host`            -> `https://host/v1/...`
 * - `https://host/v1`         -> `https://host/v1/...`
 * - `https://host/v1/chat/completions` (already complete) is kept as-is
 */
export function joinGatewayUrl(
  baseUrl: string,
  kind: 'models' | 'chatCompletions',
): string {
  const trimmed = baseUrl.replace(/\/+$/, '');
  const suffix = kind === 'models' ? '/models' : '/chat/completions';
  if (kind === 'chatCompletions' && trimmed.endsWith('/chat/completions')) {
    return trimmed;
  }
  if (kind === 'models' && trimmed.endsWith('/models')) {
    return trimmed;
  }
  if (trimmed.endsWith('/v1')) {
    return `${trimmed}${suffix}`;
  }
  return `${trimmed}/v1${suffix}`;
}

function serializeMessage(message: ChatMessageInput): {
  role: string;
  content: string | unknown[];
} {
  return { role: message.role, content: message.content };
}

/** Default adapter for LiteLLM / One-API / OpenRouter style gateways. */
export class OpenAICompatibleAdapter {
  buildModelsRequest(
    profile: GatewayProfile,
    apiKey: string,
  ): GatewayRequestSpec {
    return {
      url: joinGatewayUrl(profile.baseUrl, 'models'),
      init: {
        method: 'GET',
        headers: this.headers(profile, apiKey),
      },
    };
  }

  buildChatRequest(
    profile: GatewayProfile,
    apiKey: string,
    input: StreamChatInput,
  ): GatewayRequestSpec {
    const body: Record<string, unknown> = {
      model: input.model,
      messages: input.messages.map(serializeMessage),
      stream: true,
      ...mapThinkingToOpenAIParams(input.thinkingLevel),
    };
    if (input.temperature !== undefined) {
      body.temperature = input.temperature;
    }
    return {
      url: joinGatewayUrl(profile.baseUrl, 'chatCompletions'),
      init: {
        method: 'POST',
        headers: {
          ...this.headers(profile, apiKey),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        ...(input.signal ? { signal: input.signal } : {}),
      },
    };
  }

  parseStreamPayload(payload: string): ParsedStreamDelta {
    return parseStreamPayload(payload);
  }

  private headers(
    profile: GatewayProfile,
    apiKey: string,
  ): Record<string, string> {
    return {
      Authorization: `Bearer ${apiKey}`,
      ...(profile.customHeaders ?? {}),
    };
  }
}
