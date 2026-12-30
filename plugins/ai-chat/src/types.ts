import type {
  PluginContext,
  StoredAttachment,
  ThinkingLevel,
} from '@family-ai/plugin-sdk';

/** Plugin settings persisted under `v1:settings` (see design §9). */
export interface AiChatSettings {
  profileId?: string;
  modelId?: string;
  thinkingLevel: ThinkingLevel;
  systemPrompt?: string;
}

/** Session index entry persisted under `v1:sessions:index` (no message body). */
export interface ChatSession {
  id: string;
  title: string;
  /** Frozen at session creation from settings/fallback (design §5.2). */
  profileId: string;
  modelId: string;
  thinkingLevel: ThinkingLevel;
  createdAt: number;
  updatedAt: number;
}

export type MessageStatus = 'streaming' | 'done' | 'error' | 'aborted';

/**
 * Stored message. User messages may carry image attachments as host
 * `StoredAttachment` metadata refs only (never base64 — the file bytes
 * stay in the host's private store and are re-read via
 * `ctx.files.readAsDataUrl` at send time). Absent on text-only
 * messages so pre-attachment records stay byte-identical.
 */
export interface ChatStoredMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  text: string;
  /** User messages only; omit (never `[]`) when there are none. */
  attachments?: StoredAttachment[];
  /** Assistant messages only; never sent back as history (design §8). */
  reasoning?: string;
  status: MessageStatus;
  /** Assistant snapshot of the model actually requested. */
  modelId?: string;
  /** Assistant snapshot of the thinking level actually requested. */
  thinkingLevel?: ThinkingLevel;
  finishReason?: string;
  /** Error summary for `status: 'error'`; never holds secrets. */
  error?: string;
  /**
   * Automatic retries already performed for this reply (absent/0 = first
   * attempt only). Set while `streaming` so the bubble can show
   * 正在重试， and kept on the terminal message as an audit trail;
   * manual retry resets it.
   */
  retryCount?: number;
  createdAt: number;
}

/** Count-based progress for batch image work (picking or sending). */
export interface AttachmentProgress {
  done: number;
  total: number;
}

/**
 * In-flight image send state shown on the streaming assistant bubble:
 * `preparing` counts local data-URL reads (image by image), `uploading`
 * covers the gateway POST until the first streamed delta arrives (the
 * host `fetch` exposes no byte-level upload progress, so this phase is
 * necessarily indeterminate).
 */
export interface ImageSendProgress extends AttachmentProgress {
  phase: 'preparing' | 'uploading';
}

/** profile + model + thinking selection, shared by draft and session state. */
export interface SelectionState {
  profileId: string;
  modelId: string;
  thinkingLevel: ThinkingLevel;
}

/** Slot props (design §4). The host route assembler passes `ctx`; the other
 * assemblers land with the host shell and follow the same shape. */
export interface RouteSlotProps {
  ctx?: PluginContext;
  /** Host back navigation; a route page owns its header (see App.tsx assembler). */
  onBack?: () => void;
  /**
   * True when the host mounts this route as a bottom-tab page: the
   * host shell owns the bottom chrome and its safe-area inset, so
   * the page must not apply the bottom inset itself.
   */
  embedded?: boolean;
  /**
   * Host-measured bottom spacing (dp) the embedded page must reserve
   * below its bottom content for the shell's overlay tab bar, whose
   * height only the host knows. Absent when not embedded; 0 while
   * the keyboard is up (the bar unmounts then); on the chat tab,
   * where the host hides the bar, it is just the bottom safe-area
   * inset so the composer still clears the system bar.
   */
  bottomContentInset?: number;
}

export interface HomeCardSlotProps {
  ctx?: PluginContext;
  onPress?: () => void;
}

export interface SettingsSlotProps {
  ctx?: PluginContext;
}
