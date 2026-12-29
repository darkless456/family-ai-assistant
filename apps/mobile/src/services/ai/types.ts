/**
 * AI implementation-internal types. Plugin-facing contracts live in
 * @family-ai/plugin-sdk and are re-exported here for internal imports.
 */
export type {
  AIServiceContract,
  ChatMessageInput,
  ChatRole,
  ContentPart,
  ModelInfo,
  RefreshModelsOptions,
  StreamChatCallbacks,
  StreamChatInput,
  StreamChatResult,
  TestConnectionResult,
  ThinkingLevel,
} from '@family-ai/plugin-sdk';

export interface CreateProfileInput {
  name: string;
  baseUrl: string;
  apiKey: string;
  customHeaders?: Record<string, string>;
}

export interface ParsedStreamDelta {
  content?: string;
  reasoning?: string;
  finishReason?: string;
  model?: string;
  error?: string;
  done?: boolean;
}

export class AiServiceError extends Error {
  readonly code?: string;

  constructor(message: string, code?: string) {
    super(message);
    this.name = 'AiServiceError';
    this.code = code;
  }
}

export class AiGatewayError extends AiServiceError {
  readonly status: number;
  readonly body: string;

  constructor(status: number, body: string) {
    super(`Gateway request failed with HTTP ${status}: ${body}`, 'gateway_error');
    this.name = 'AiGatewayError';
    this.status = status;
    this.body = body;
  }
}
