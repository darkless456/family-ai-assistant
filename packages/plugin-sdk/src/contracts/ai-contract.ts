import { GatewayProfile } from './storage-contract';

export type ThinkingLevel = 'off' | 'low' | 'medium' | 'high' | 'max';

export type ChatRole = 'system' | 'user' | 'assistant';

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }
  | {
      type: 'file';
      file: { filename?: string; file_data?: string; url?: string };
    };

export interface ChatMessageInput {
  role: ChatRole;
  content: string | ContentPart[];
}

export interface ModelInfo {
  id: string;
  ownedBy?: string;
  created?: number;
}

export interface StreamChatInput {
  profileId?: string;
  model: string;
  messages: ChatMessageInput[];
  thinkingLevel?: ThinkingLevel;
  temperature?: number;
  signal?: AbortSignal;
}

export interface StreamChatResult {
  content: string;
  reasoning: string;
  finishReason?: string;
  model?: string;
}

export interface StreamChatCallbacks {
  onContent?: (delta: string) => void;
  onReasoning?: (delta: string) => void;
  onDone?: (result: StreamChatResult) => void;
  onError?: (error: Error) => void;
}

export interface TestConnectionResult {
  ok: boolean;
  latencyMs?: number;
  error?: string;
}

export interface RefreshModelsOptions {
  /**
   * Bypass the fresh-cache window (and any background-refresh backoff)
   * and fetch `/models` now. An identical in-flight request is still
   * joined rather than duplicated.
   */
  force?: boolean;
}

/** Plugin-facing AI capability. Never exposes API keys. */
export interface AIServiceContract {
  /**
   * Models for a profile, stale-while-revalidate: a cached list (fresh
   * or stale) resolves immediately while a stale entry refreshes in the
   * background. With no cache at all this fetches and can reject.
   */
  listModels(profileId?: string): Promise<ModelInfo[]>;
  /**
   * Awaited model refresh for callers that need the fresh list (picker
   * convergence after showing cached models, manual refresh, connection
   * tests). Without `force`, a fresh cache resolves instantly and a
   * recently-failed background refresh yields the stale list instead of
   * hammering the gateway; `force` always fetches. Rejects on failure —
   * callers with a list already on screen keep showing it.
   */
  refreshModels(
    profileId?: string,
    options?: RefreshModelsOptions,
  ): Promise<ModelInfo[]>;
  streamChat(
    input: StreamChatInput,
    callbacks?: StreamChatCallbacks,
  ): Promise<StreamChatResult>;
  testConnection(profileId?: string): Promise<TestConnectionResult>;
  getProfiles(): Promise<GatewayProfile[]>;
}
