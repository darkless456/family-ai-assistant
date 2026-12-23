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

/** Plugin-facing AI capability. Never exposes API keys. */
export interface AIServiceContract {
  listModels(profileId?: string): Promise<ModelInfo[]>;
  streamChat(
    input: StreamChatInput,
    callbacks?: StreamChatCallbacks,
  ): Promise<StreamChatResult>;
  testConnection(profileId?: string): Promise<TestConnectionResult>;
  getProfiles(): Promise<GatewayProfile[]>;
}
