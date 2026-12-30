import type {
  ChatMessageInput,
  ContentPart,
  GatewayProfile,
  ModelInfo,
  StoredAttachment,
  ThinkingLevel,
} from '@family-ai/plugin-sdk';

import type {
  AiChatSettings,
  ChatSession,
  ChatStoredMessage,
  ImageSendProgress,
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

/** Per-message image cap: bounds request size and vision-token cost. */
export const MAX_ATTACHMENTS_PER_MESSAGE = 4;

/** Local display URI for a stored attachment (thumb, else file URI). */
export function attachmentUri(attachment: StoredAttachment): string {
  return attachment.thumbUri ?? attachment.uri ?? attachment.localPath;
}

/** Image attachments of a message, capped (other kinds never render/send yet). */
export function messageImages(
  message: ChatStoredMessage,
): StoredAttachment[] {
  return (message.attachments ?? [])
    .filter((attachment) => attachment.kind === 'image')
    .slice(0, MAX_ATTACHMENTS_PER_MESSAGE);
}

/**
 * Images of an attachment list that may actually be sent: image kind
 * only, capped per message. Shared by send/retry so their progress
 * totals always agree with `buildHistoryWithAttachments`.
 */
export function sendableImages(
  attachments: readonly StoredAttachment[],
): StoredAttachment[] {
  return attachments
    .filter((attachment) => attachment.kind === 'image')
    .slice(0, MAX_ATTACHMENTS_PER_MESSAGE);
}

/**
 * Append one prepared image to the composer draft: deduped by id and
 * capped, reporting whether the cap dropped anything (`exceeded`
 * drives the "at most N images" notice). Pure step of the incremental
 * pick loop in `useAiChat.pickImages`.
 */
export function appendDraftAttachment(
  existing: readonly StoredAttachment[],
  attachment: StoredAttachment,
): { attachments: StoredAttachment[]; exceeded: boolean } {
  if (existing.some((entry) => entry.id === attachment.id)) {
    return { attachments: [...existing], exceeded: false };
  }
  const merged = [...existing, attachment];
  return {
    attachments: merged.slice(0, MAX_ATTACHMENTS_PER_MESSAGE),
    exceeded: merged.length > MAX_ATTACHMENTS_PER_MESSAGE,
  };
}

/** `[图片]` / `[图片 ×3]` placeholder used when bytes are not sent. */
export function imagePlaceholder(count: number): string {
  return count > 1 ? `[图片 ×${count}]` : '[图片]';
}

/**
 * Insert text at a composer selection (emoji taps), replacing the
 * selected range. Out-of-range selections clamp to the text bounds.
 * Returns the new text and the cursor position after the insertion.
 */
export function insertAtSelection(
  text: string,
  insert: string,
  selectionStart: number,
  selectionEnd: number,
): { text: string; cursor: number } {
  const start = Math.min(
    Math.max(0, Math.floor(selectionStart)),
    text.length,
  );
  const end = Math.min(Math.max(start, Math.floor(selectionEnd)), text.length);
  return {
    text: text.slice(0, start) + insert + text.slice(end),
    cursor: start + insert.length,
  };
}

/**
 * Auto-retry budget for a single assistant reply (the overseas gateway
 * drops/hangs often enough that the first failure is usually transient):
 * after the initial attempt, up to this many automatic retries, waiting
 * 1s / 2s / 4s between attempts. Manual retry (the bubble button) resets
 * the budget. User-initiated stop is never retried.
 */
export const MAX_AUTO_RETRIES = 3;
export const AUTO_RETRY_BASE_DELAY_MS = 1_000;
export const AUTO_RETRY_MAX_DELAY_MS = 8_000;

/** Delay before auto-retry number `retryNumber` (1-based): 1s, 2s, 4s, … capped. */
export function getAutoRetryDelayMs(retryNumber: number): number {
  const exponent = Math.max(0, Math.floor(retryNumber) - 1);
  return Math.min(
    AUTO_RETRY_MAX_DELAY_MS,
    AUTO_RETRY_BASE_DELAY_MS * 2 ** exponent,
  );
}

/**
 * Whether a `streamChat` failure is worth an automatic retry. The host
 * error classes are host-internal, so classification duck-types the
 * `status`/`code` the host error carries and falls back to the HTTP
 * status embedded in its message (`Gateway request failed with HTTP …`).
 * Transient failures (network drop, timeout, 408/409/425/429/5xx, stream
 * errors) retry; deterministic ones (4xx auth/bad-request/not-found,
 * missing API key, unknown profile, abort) do not — retrying cannot fix
 * them and only delays the manual-retry/reselect guidance.
 */
export function isRetryableError(error: unknown): boolean {
  if (error instanceof Error && error.name === 'AbortError') {
    return false;
  }
  const record =
    error !== null && typeof error === 'object'
      ? (error as { status?: unknown; code?: unknown })
      : null;
  if (typeof record?.status === 'number') {
    const { status } = record;
    return (
      status === 408 || status === 409 || status === 425 || status === 429 ||
      status >= 500
    );
  }
  if (record?.code === 'missing_api_key' || record?.code === 'aborted') {
    return false;
  }
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : '';
  const httpStatus = /HTTP (\d{3})/.exec(message);
  if (httpStatus) {
    const status = Number(httpStatus[1]);
    return (
      status === 408 || status === 409 || status === 425 || status === 429 ||
      status >= 500
    );
  }
  if (
    /api key|profile not found|no gateway profile|unauthorized|forbidden/i.test(
      message,
    )
  ) {
    return false;
  }
  // Unknown failures (network TypeError, hung/reset stream, stream_error
  // payloads) are overwhelmingly transient on an overseas link; the
  // bounded retry budget keeps a genuinely bad failure cheap to escape
  // via 停止.
  return true;
}

export const MESSAGE_STATUS_LABELS: Record<
  ChatStoredMessage['status'],
  string
> = {
  streaming: '生成中',
  done: '已完成',
  error: '失败',
  aborted: '已停止',
};

/**
 * Meta line parts under an assistant card (model · thinking · status ·
 * retry count). User messages have no meta line.
 */
export function buildMessageMeta(message: ChatStoredMessage): string[] {
  if (message.role !== 'assistant') {
    return [];
  }
  const parts: string[] = [];
  if (message.modelId) {
    parts.push(shortModelName(message.modelId));
  }
  if (message.thinkingLevel) {
    parts.push(THINKING_LABELS[message.thinkingLevel]);
  }
  parts.push(MESSAGE_STATUS_LABELS[message.status]);
  if (message.retryCount && message.retryCount > 0) {
    parts.push(`重试 ${message.retryCount} 次`);
  }
  return parts;
}

/**
 * WeChat-style failure rendering: a failed/stopped assistant reply with
 * no partial content renders no bubble (and no meta line) at all — the
 * failure is signalled only by the badge beside the user message. A
 * reply with partial text/reasoning keeps its bubble.
 */
export function shouldRenderMessageBubble(
  message: ChatStoredMessage,
): boolean {
  return (
    message.role === 'user' ||
    !!message.text ||
    !!message.reasoning ||
    (message.status !== 'error' && message.status !== 'aborted')
  );
}

/**
 * The retry button sits beside the user message that needs resending
 * (identified by `retryTargetId`, the failed reply's id) — never beside
 * the assistant placeholder — and only when a retry handler exists.
 */
export function shouldShowRetryButton(
  message: ChatStoredMessage,
  retryTargetId: string | undefined,
  hasRetryHandler: boolean,
): boolean {
  return message.role === 'user' && !!retryTargetId && hasRetryHandler;
}

/**
 * For a user message, the id of its failed/stopped assistant reply
 * (exchanges are strict user→assistant pairs), or undefined when the
 * reply is missing, still streaming, or done. Pure pairing lookup used
 * by ChatScreen to place the retry badge.
 */
export function retryTargetIdForMessage(
  messages: readonly ChatStoredMessage[],
  messageId: string,
): string | undefined {
  const index = messages.findIndex((message) => message.id === messageId);
  if (index < 0) {
    return undefined;
  }
  const message = messages[index];
  const reply = messages[index + 1];
  return message.role === 'user' &&
    reply?.role === 'assistant' &&
    (reply.status === 'error' || reply.status === 'aborted')
    ? reply.id
    : undefined;
}

/**
 * Index of the user message a manual retry resends: the last user
 * message before `targetIndex` (the failed assistant reply), or -1
 * when there is none.
 */
export function findPrecedingUserIndex(
  messages: readonly ChatStoredMessage[],
  targetIndex: number,
): number {
  for (let index = targetIndex - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === 'user') {
      return index;
    }
  }
  return -1;
}

/**
 * Label of the streaming row under an assistant bubble. In-flight
 * image-send phases win until the first delta clears the progress;
 * then auto-retry beats the thinking/generating defaults.
 */
export function streamingLabelFor(
  message: Pick<ChatStoredMessage, 'text' | 'reasoning' | 'retryCount'>,
  sendProgress: ImageSendProgress | null | undefined,
): string {
  if (sendProgress) {
    return sendProgress.phase === 'preparing'
      ? `正在准备图片 ${sendProgress.done}/${sendProgress.total}…`
      : '正在上传图片…';
  }
  if (message.retryCount && message.retryCount > 0) {
    return `网络不稳定，正在重试（第 ${message.retryCount} 次）…`;
  }
  return message.reasoning && !message.text ? '思考中…' : '生成中…';
}

/**
 * Model-picker search filter (shared by the picker sheet and the
 * settings screen): case-insensitive substring on the model id only.
 * A blank keyword returns the input array unchanged (same reference).
 */
export function filterModels(
  models: readonly ModelInfo[],
  search: string,
): ModelInfo[] {
  const keyword = search.trim().toLowerCase();
  if (!keyword) {
    return models as ModelInfo[];
  }
  return models.filter((model) => model.id.toLowerCase().includes(keyword));
}

/** Whether the composer send action is enabled (ChatScreen gate). */
export function canSendChat(input: {
  permissionDenied: boolean;
  text: string;
  attachmentCount: number;
  profileId: string;
  modelId: string;
  sending: boolean;
  pickInProgress: boolean;
}): boolean {
  return (
    !input.permissionDenied &&
    (input.text.trim() !== '' || input.attachmentCount > 0) &&
    input.profileId !== '' &&
    input.modelId !== '' &&
    !input.sending &&
    !input.pickInProgress
  );
}

/** Fresh streaming slate for a manual retry: clears content and the auto-retry budget. */
export function resetMessageForRetry(
  message: ChatStoredMessage,
  selection: SelectionState,
): ChatStoredMessage {
  return {
    ...message,
    text: '',
    reasoning: undefined,
    status: 'streaming',
    error: undefined,
    retryCount: undefined,
    finishReason: undefined,
    modelId: selection.modelId,
    thinkingLevel: selection.thinkingLevel,
  };
}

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
  // Count text (+ a placeholder allowance for images), never file bytes:
  // the char window guards context size, and data URLs are resolved later.
  return message.text.length + messageImages(message).length * 8;
}

/** Tail selection shared by both history builders (see buildHistory). */
function selectHistoryMessages(
  messages: readonly ChatStoredMessage[],
): ChatStoredMessage[] {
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
  return selected;
}

/** Text sent for a message when its image bytes are not included. */
function placeholderText(message: ChatStoredMessage): string {
  const images = messageImages(message);
  if (images.length === 0) {
    return message.text;
  }
  const placeholder = imagePlaceholder(images.length);
  return message.text ? `${message.text}\n${placeholder}` : placeholder;
}

/**
 * Build the chat history sent to the gateway (design §8): optional system
 * prompt first, then the tail of user messages and `done` assistant
 * messages within the count/char windows. Reasoning and failed/aborted/
 * streaming assistant messages never enter history. Image attachments
 * degrade to `[图片]` placeholders here; use
 * `buildHistoryWithAttachments` to send real image bytes.
 */
export function buildHistory(
  messages: readonly ChatStoredMessage[],
  systemPrompt?: string,
): ChatMessageInput[] {
  const history: ChatMessageInput[] = [];
  if (systemPrompt && systemPrompt.trim() !== '') {
    history.push({ role: 'system', content: systemPrompt });
  }
  for (const message of selectHistoryMessages(messages)) {
    history.push({ role: message.role, content: placeholderText(message) });
  }
  return history;
}

/** Resolves one stored attachment to a gateway data URL (host file read). */
export type AttachmentDataUrlResolver = (
  attachment: StoredAttachment,
) => Promise<string>;

/**
 * Like `buildHistory`, but the most recent selected message carrying
 * images sends them as real `image_url` content parts (resolved via
 * the host reader); older image turns degrade to `[图片]` placeholder
 * text so multi-turn chats don't resend every historical image each
 * round. Per-image read failures degrade that image to the placeholder
 * instead of failing the whole send. Messages without images keep
 * plain-string content, preserving text-only gateway compatibility.
 * `onImageProgress` fires after each image read attempt (success or
 * failure) so the send UI can show preparation progress.
 */
export async function buildHistoryWithAttachments(
  messages: readonly ChatStoredMessage[],
  systemPrompt?: string,
  resolveDataUrl?: AttachmentDataUrlResolver,
  onImageProgress?: (done: number, total: number) => void,
): Promise<ChatMessageInput[]> {
  const selected = selectHistoryMessages(messages);
  let lastImageIndex = -1;
  selected.forEach((message, index) => {
    if (messageImages(message).length > 0) {
      lastImageIndex = index;
    }
  });

  const history: ChatMessageInput[] = [];
  if (systemPrompt && systemPrompt.trim() !== '') {
    history.push({ role: 'system', content: systemPrompt });
  }
  for (const [index, message] of selected.entries()) {
    const images = messageImages(message);
    if (index !== lastImageIndex || !resolveDataUrl) {
      history.push({ role: message.role, content: placeholderText(message) });
      continue;
    }
    const parts: ContentPart[] = [];
    if (message.text) {
      parts.push({ type: 'text', text: message.text });
    }
    let resolved = 0;
    for (const attachment of images) {
      try {
        const url = await resolveDataUrl(attachment);
        parts.push({ type: 'image_url', image_url: { url } });
      } catch {
        // Deleted/unreadable file: placeholder below covers it.
      }
      resolved += 1;
      onImageProgress?.(resolved, images.length);
    }
    if (parts.some((part) => part.type === 'image_url')) {
      history.push({ role: message.role, content: parts });
    } else {
      history.push({ role: message.role, content: placeholderText(message) });
    }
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
