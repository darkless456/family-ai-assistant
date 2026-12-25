import type {
  ChatMessageInput,
  GatewayProfile,
  ThinkingLevel,
} from '@family-ai/plugin-sdk';

import type {
  AiChatSettings,
  ChatSession,
  ChatStoredMessage,
  SelectionState,
} from './types';

export const THINKING_LEVELS: readonly ThinkingLevel[] = [
  'off',
  'low',
  'medium',
  'high',
  'max',
];

export const THINKING_LABELS: Record<ThinkingLevel, string> = {
  off: '关闭',
  low: '低',
  medium: '中',
  high: '高',
  max: '最高',
};

/**
 * Per-level guidance shown in the picker tip box (design §6): what the
 * level does, its speed/usage tradeoff, and when to pick it.
 */
export const THINKING_TIPS: Record<ThinkingLevel, string> = {
  off: '不做深入思考，回答最快、最省用量，适合简单问答和闲聊；复杂问题可能想得不够细。',
  low: '做少量思考，速度快、用量低，适合查信息、简单建议这类日常小问题。',
  medium: '速度与质量均衡，也是新对话的默认档位，适合大多数日常问题；拿不准时选它。',
  high: '会更深入地分析，回答更细致，但等待时间更长、用量更高，适合写方案、处理较复杂的问题。',
  max: '最深推理，会花最多时间和用量反复斟酌，适合特别复杂的问题；日常问题没必要开到最高。',
};

export const DEFAULT_THINKING_LEVEL: ThinkingLevel = 'medium';

/** Default system prompt; the settings page may override or clear it. */
export const DEFAULT_SYSTEM_PROMPT =
  '你是家庭AI管家，回答简洁自然，面向家庭成员用中文回复。';

export const DEFAULT_TITLE = '新对话';

/** Empty-profile guidance; mirrors the host home hint (design §5.1). */
export const NO_PROFILE_GUIDANCE =
  '尚未配置 AI 网关：在 apps/mobile/.env.dev 中填入 EXPO_PUBLIC_AI_API_BASE_URL 与 EXPO_PUBLIC_AI_API_KEY 后重新打包。';

/** History window (design §8). */
export const HISTORY_MAX_MESSAGES = 20;
export const HISTORY_MAX_CHARS = 24_000;

export function isThinkingLevel(value: unknown): value is ThinkingLevel {
  return (
    typeof value === 'string' &&
    (THINKING_LEVELS as readonly string[]).includes(value)
  );
}

function nonEmpty(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== ''
    ? value
    : undefined;
}

export function mergeSettings(
  input?: Partial<AiChatSettings> | null,
): AiChatSettings {
  return {
    profileId: nonEmpty(input?.profileId),
    modelId: nonEmpty(input?.modelId),
    thinkingLevel: isThinkingLevel(input?.thinkingLevel)
      ? input.thinkingLevel
      : DEFAULT_THINKING_LEVEL,
    // An explicitly stored empty string means "no system prompt"; only a
    // missing field falls back to the default copy.
    systemPrompt:
      input?.systemPrompt !== undefined
        ? input.systemPrompt
        : DEFAULT_SYSTEM_PROMPT,
  };
}

/** Title length cap shared by the local fallback and AI-generated titles. */
export const TITLE_MAX_CHARS = 24;

/** Local fallback title rule: first non-empty line, first 24 characters. */
export function makeTitle(text: string): string {
  const line = text
    .split('\n')
    .map((part) => part.trim())
    .find((part) => part !== '');
  if (!line) {
    return DEFAULT_TITLE;
  }
  return Array.from(line).slice(0, TITLE_MAX_CHARS).join('');
}

/**
 * Clean a model-generated title: first non-empty line, surrounding
 * quotes, a leading `标题：` prefix, list markers and trailing
 * punctuation stripped, whitespace collapsed, capped at
 * TITLE_MAX_CHARS. Returns null when nothing usable remains, so the
 * caller keeps the local fallback title.
 */
export function cleanGeneratedTitle(raw: string): string | null {
  const line = raw
    .split('\n')
    .map((part) => part.trim())
    .find((part) => part !== '');
  if (!line) {
    return null;
  }
  const cleaned = line
    .replace(/^[“"‘'「『]+/, '')
    .replace(/[”"’'」』]+$/, '')
    .replace(/^(标题|title)\s*[:：]\s*/i, '')
    .replace(/^[#>\-•·\s]+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[。！？.!?；;：:、，,]+$/, '');
  if (!cleaned) {
    return null;
  }
  const capped = Array.from(cleaned).slice(0, TITLE_MAX_CHARS).join('').trim();
  return capped === '' ? null : capped;
}

function messageChars(message: ChatStoredMessage): number {
  return message.text.length;
}

/**
 * Build the chat history sent to the gateway (design §8): optional system
 * prompt first, then the tail of user messages and `done` assistant
 * messages within the count/char windows. Reasoning and failed/aborted/
 * streaming assistant messages never enter history.
 */
export function buildHistory(
  messages: readonly ChatStoredMessage[],
  systemPrompt?: string,
): ChatMessageInput[] {
  const eligible = messages.filter(
    (message) =>
      message.role === 'user' ||
      (message.role === 'assistant' && message.status === 'done'),
  );

  const selected: ChatStoredMessage[] = [];
  let chars = 0;
  for (let i = eligible.length - 1; i >= 0; i -= 1) {
    const message = eligible[i];
    if (selected.length >= HISTORY_MAX_MESSAGES) {
      break;
    }
    const len = messageChars(message);
    // Always keep the most recent eligible message, even if it alone
    // exceeds the char window, so history is never empty when input exists.
    if (selected.length > 0 && chars + len > HISTORY_MAX_CHARS) {
      break;
    }
    selected.unshift(message);
    chars += len;
  }

  const history: ChatMessageInput[] = [];
  if (systemPrompt && systemPrompt.trim() !== '') {
    history.push({ role: 'system', content: systemPrompt });
  }
  for (const message of selected) {
    history.push({ role: message.role, content: message.text });
  }
  return history;
}

/** Display short name: provider prefix (`vendor/model`) is dropped. */
export function shortModelName(modelId: string): string {
  if (!modelId) {
    return '未选择模型';
  }
  const slash = modelId.lastIndexOf('/');
  return slash >= 0 && slash + 1 < modelId.length
    ? modelId.slice(slash + 1)
    : modelId;
}

export function isProfileAvailable(
  profileId: string,
  profiles: readonly Pick<GatewayProfile, 'id'>[],
): boolean {
  return profiles.some((profile) => profile.id === profileId);
}

export function firstProfileId(
  profiles: readonly Pick<GatewayProfile, 'id'>[],
): string {
  return profiles[0]?.id ?? '';
}

/**
 * Send-time fallback (design §5.2): a stored profile that no longer exists
 * falls back to the first available profile and drops the model (the model
 * belonged to the gone profile); an unset profile keeps a stored modelId.
 */
export function resolveSelectionFallback(
  selection: SelectionState,
  profiles: readonly Pick<GatewayProfile, 'id'>[],
): SelectionState {
  if (selection.profileId && isProfileAvailable(selection.profileId, profiles)) {
    return selection;
  }
  if (!selection.profileId) {
    return { ...selection, profileId: firstProfileId(profiles) };
  }
  return {
    ...selection,
    profileId: firstProfileId(profiles),
    modelId: '',
  };
}

/** Picker-open normalization (design §5.3): deleted profile resets the draft. */
export function normalizeSelectionForPicker(
  selection: SelectionState,
  profiles: readonly Pick<GatewayProfile, 'id'>[],
): SelectionState {
  return resolveSelectionFallback(selection, profiles);
}

/** Insert or replace a session, keeping `updatedAt` descending order. */
export function upsertSession(
  sessions: readonly ChatSession[],
  next: ChatSession,
): ChatSession[] {
  const rest = sessions.filter((session) => session.id !== next.id);
  return [...rest, next].sort(
    (a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt,
  );
}

export function createId(
  prefix: string,
  now: number = Date.now(),
  rand: number = Math.random(),
): string {
  const suffix = Math.floor(rand * 1_000_000_000).toString(36);
  return `${prefix}-${now.toString(36)}-${suffix}`;
}

/** Compact, secret-free error summary for storage/UI (design §9). */
export function normalizeErrorMessage(error: unknown, maxLen = 300): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : '';
  const text = raw.trim() !== '' ? raw : '生成失败，请重试';
  return text.length > maxLen ? `${text.slice(0, maxLen)}…` : text;
}

/** Session-list timestamp: today `HH:mm`, yesterday `昨天`, else `M月D日`. */
export function formatSessionListTime(
  ts: number,
  now: number = Date.now(),
): string {
  const date = new Date(ts);
  const base = new Date(now);
  const sameDay =
    date.getFullYear() === base.getFullYear() &&
    date.getMonth() === base.getMonth() &&
    date.getDate() === base.getDate();
  if (sameDay) {
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }
  const yesterday = new Date(base);
  yesterday.setDate(base.getDate() - 1);
  if (
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate()
  ) {
    return '昨天';
  }
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}
