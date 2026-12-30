import type { GatewayProfile } from '@family-ai/plugin-sdk';

import { SecureStoreAdapter, generateId } from '../storage/types';
import { OpenAICompatibleAdapter } from './openai-compatible-adapter';
import { SseParser } from './sse-parser';
import {
  AIServiceContract,
  AiGatewayError,
  AiServiceError,
  CreateProfileInput,
  ModelInfo,
  RefreshModelsOptions,
  StreamChatCallbacks,
  StreamChatInput,
  StreamChatResult,
  TestConnectionResult,
} from './types';

export interface GatewayProfileRepository {
  listProfiles(): Promise<GatewayProfile[]>;
  saveProfile(profile: GatewayProfile): Promise<void>;
  removeProfile(id: string): Promise<void>;
}

/** Persistent (cross-restart) per-profile model-list cache. */
export interface GatewayModelCacheRepository {
  getModelCache(profileId: string): Promise<ModelCacheEntry | null>;
  saveModelCache(profileId: string, entry: ModelCacheEntry): Promise<void>;
  removeModelCache(profileId: string): Promise<void>;
}

export interface ModelCacheEntry {
  fetchedAt: number;
  models: ModelInfo[];
}

export interface AIServiceDeps {
  profiles: GatewayProfileRepository;
  secureStore: SecureStoreAdapter;
  /** Optional cross-restart model-list cache; without it only the in-memory cache applies. */
  modelCache?: GatewayModelCacheRepository;
  fetchFn?: typeof fetch;
  adapter?: OpenAICompatibleAdapter;
  now?: () => number;
  /** Fresh window: within it, cached models are served without refreshing. Past it, stale-while-revalidate applies. Default 5 min. */
  modelCacheTtlMs?: number;
  /** After a failed refresh, background retries wait this long before trying again (manual force ignores it). Default 60s. */
  modelRefreshBackoffMs?: number;
  /** Abort /models requests that hang with no response (bad middlebox
   * paths can stall after TCP connect, which would otherwise leave the
   * model picker spinning forever). Default 15s. */
  modelsTimeoutMs?: number;
  /** Callback throttling window for stream deltas (50-100ms per design). */
  streamFlushIntervalMs?: number;
}

interface CachedModelList {
  at: number;
  models: ModelInfo[];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'AbortError' || error.message.toLowerCase().includes('aborted'))
  );
}

/**
 * Host-owned AI capability. API keys are read from SecureStore here and
 * nowhere else; plugins only ever see profiles without secrets.
 */
export class AIService implements AIServiceContract {
  private readonly fetchFn: typeof fetch;
  private readonly adapter: OpenAICompatibleAdapter;
  private readonly now: () => number;
  private readonly modelCacheTtlMs: number;
  private readonly modelRefreshBackoffMs: number;
  private readonly modelsTimeoutMs: number;
  private readonly streamFlushIntervalMs: number;
  /** L1 in-memory model lists; hydrated lazily from the persistent cache (L2). */
  private readonly modelCache = new Map<string, CachedModelList>();
  /** Profiles whose L2 entry was already consulted this process. */
  private readonly modelPersistentLoaded = new Set<string>();
  /** In-flight /models fetches per profile, so concurrent callers
   * (prefetch + picker open) share one gateway request. */
  private readonly modelInflight = new Map<string, Promise<ModelInfo[]>>();
  /** Last failed refresh per profile; suppresses background retries during backoff. */
  private readonly modelLastFailureAt = new Map<string, number>();
  /** Bumped on profile deletion so an in-flight fetch cannot resurrect its cache. */
  private readonly modelCacheEpochs = new Map<string, number>();

  constructor(private readonly deps: AIServiceDeps) {
    this.fetchFn = deps.fetchFn ?? globalThis.fetch.bind(globalThis);
    this.adapter = deps.adapter ?? new OpenAICompatibleAdapter();
    this.now = deps.now ?? Date.now;
    this.modelCacheTtlMs = deps.modelCacheTtlMs ?? 5 * 60 * 1000;
    this.modelRefreshBackoffMs = deps.modelRefreshBackoffMs ?? 60_000;
    this.modelsTimeoutMs = deps.modelsTimeoutMs ?? 15_000;
    this.streamFlushIntervalMs = deps.streamFlushIntervalMs ?? 75;
  }

  async getProfiles(): Promise<GatewayProfile[]> {
    return this.deps.profiles.listProfiles();
  }

  async createProfile(input: CreateProfileInput): Promise<GatewayProfile> {
    if (!input.apiKey) {
      throw new AiServiceError('API key must not be empty');
    }
    const id = generateId('gw');
    const profile: GatewayProfile = {
      id,
      name: input.name,
      baseUrl: input.baseUrl,
      apiKeyRef: `gateway_${id}`,
      ...(input.customHeaders ? { customHeaders: input.customHeaders } : {}),
    };
    await this.deps.secureStore.setItemAsync(profile.apiKeyRef, input.apiKey);
    await this.deps.profiles.saveProfile(profile);
    return profile;
  }

  async deleteProfile(id: string): Promise<void> {
    const profiles = await this.deps.profiles.listProfiles();
    const target = profiles.find((profile) => profile.id === id);
    await this.deps.profiles.removeProfile(id);
    if (target) {
      await this.deps.secureStore.deleteItemAsync(target.apiKeyRef);
    }
    this.modelCache.delete(id);
    this.modelPersistentLoaded.delete(id);
    this.modelLastFailureAt.delete(id);
    this.modelInflight.delete(id);
    this.modelCacheEpochs.set(id, (this.modelCacheEpochs.get(id) ?? 0) + 1);
    if (this.deps.modelCache) {
      try {
        await this.deps.modelCache.removeModelCache(id);
      } catch (error) {
        console.warn(
          `[AIService] failed to remove cached models for profile ${id}: ${errorMessage(error)}`,
        );
      }
    }
  }

  async listModels(profileId?: string): Promise<ModelInfo[]> {
    const profile = await this.resolveProfile(profileId);
    const cached = await this.getCachedModels(profile.id);
    if (cached) {
      // Stale-while-revalidate: serve what we have now (overseas gateways
      // can take seconds) and refresh behind it. No cache at all still
      // fetches up front below, preserving the old error/timeout surface.
      if (this.now() - cached.at >= this.modelCacheTtlMs) {
        this.triggerBackgroundRefresh(profile);
      }
      return cached.models;
    }
    return this.fetchModelsDeduped(profile);
  }

  async refreshModels(
    profileId?: string,
    options?: RefreshModelsOptions,
  ): Promise<ModelInfo[]> {
    const profile = await this.resolveProfile(profileId);
    const inflight = this.modelInflight.get(profile.id);
    if (inflight) {
      return inflight;
    }
    if (!options?.force) {
      const cached = await this.getCachedModels(profile.id);
      if (cached) {
        if (this.now() - cached.at < this.modelCacheTtlMs) {
          return cached.models;
        }
        if (this.isInBackoff(profile.id)) {
          return cached.models;
        }
      }
    }
    return this.fetchModelsDeduped(profile);
  }

  private async getCachedModels(
    profileId: string,
  ): Promise<CachedModelList | null> {
    const memory = this.modelCache.get(profileId);
    if (memory) {
      return memory;
    }
    if (!this.deps.modelCache || this.modelPersistentLoaded.has(profileId)) {
      return null;
    }
    this.modelPersistentLoaded.add(profileId);
    try {
      const entry = await this.deps.modelCache.getModelCache(profileId);
      if (!entry || !Array.isArray(entry.models)) {
        return null;
      }
      const cached: CachedModelList = { at: entry.fetchedAt, models: entry.models };
      this.modelCache.set(profileId, cached);
      return cached;
    } catch (error) {
      console.warn(
        `[AIService] failed to load cached models for profile ${profileId}: ${errorMessage(error)}`,
      );
      return null;
    }
  }

  private isInBackoff(profileId: string): boolean {
    const failedAt = this.modelLastFailureAt.get(profileId);
    return (
      failedAt !== undefined && this.now() - failedAt < this.modelRefreshBackoffMs
    );
  }

  private triggerBackgroundRefresh(profile: GatewayProfile): void {
    if (this.modelInflight.has(profile.id) || this.isInBackoff(profile.id)) {
      return;
    }
    void this.fetchModelsDeduped(profile).catch(() => undefined);
  }

  private async fetchModelsDeduped(
    profile: GatewayProfile,
  ): Promise<ModelInfo[]> {
    const inflight = this.modelInflight.get(profile.id);
    if (inflight) {
      return inflight;
    }
    const epoch = this.modelCacheEpochs.get(profile.id) ?? 0;
    const request = this.fetchModels(profile, epoch).then(
      (models) => {
        this.modelLastFailureAt.delete(profile.id);
        return models;
      },
      (error: unknown) => {
        this.modelLastFailureAt.set(profile.id, this.now());
        throw error;
      },
    );
    this.modelInflight.set(profile.id, request);
    try {
      return await request;
    } finally {
      if (this.modelInflight.get(profile.id) === request) {
        this.modelInflight.delete(profile.id);
      }
    }
  }

  private async fetchModels(
    profile: GatewayProfile,
    epoch: number,
  ): Promise<ModelInfo[]> {
    const apiKey = await this.requireApiKey(profile);
    const spec = this.adapter.buildModelsRequest(profile, apiKey);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.modelsTimeoutMs);
    let response: Response;
    try {
      response = await this.fetchFn(spec.url, {
        ...spec.init,
        signal: controller.signal,
      });
    } catch (error) {
      if (isAbortError(error) || controller.signal.aborted) {
        const timeoutError = new AiServiceError(
          `模型列表请求超时（${Math.round(this.modelsTimeoutMs / 1000)} 秒无响应）：${spec.url}`,
          'timeout',
        );
        console.warn(
          `[AIService] listModels timed out for profile ${profile.id}: ${spec.url}`,
        );
        throw timeoutError;
      }
      console.warn(
        `[AIService] listModels failed for profile ${profile.id}: ${spec.url}: ${errorMessage(error)}`,
      );
      throw error;
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) {
      throw new AiGatewayError(response.status, await this.readBodySnippet(response));
    }
    const json = (await response.json()) as { data?: unknown };
    const rawList = Array.isArray(json.data) ? json.data : [];
    const models: ModelInfo[] = [];
    for (const entry of rawList) {
      if (entry && typeof entry === 'object') {
        const record = entry as Record<string, unknown>;
        if (typeof record.id === 'string') {
          models.push({
            id: record.id,
            ...(typeof record.owned_by === 'string'
              ? { ownedBy: record.owned_by }
              : {}),
            ...(typeof record.created === 'number'
              ? { created: record.created }
              : {}),
          });
        }
      }
    }
    // A fetch started before its profile was deleted must not resurrect
    // the cache (epoch bumped by deleteProfile); the caller still gets
    // the parsed list either way.
    if ((this.modelCacheEpochs.get(profile.id) ?? 0) === epoch) {
      const fetchedAt = this.now();
      this.modelCache.set(profile.id, { at: fetchedAt, models });
      this.modelPersistentLoaded.add(profile.id);
      if (this.deps.modelCache) {
        try {
          await this.deps.modelCache.saveModelCache(profile.id, {
            fetchedAt,
            models,
          });
        } catch (error) {
          console.warn(
            `[AIService] failed to persist cached models for profile ${profile.id}: ${errorMessage(error)}`,
          );
        }
      }
    }
    return models;
  }

  async testConnection(profileId?: string): Promise<TestConnectionResult> {
    const startedAt = this.now();
    try {
      // Force: a stale-while-revalidate listModels could report success
      // from cache while the gateway is actually unreachable.
      await this.refreshModels(profileId, { force: true });
      return { ok: true, latencyMs: Math.max(0, this.now() - startedAt) };
    } catch (error) {
      return { ok: false, error: errorMessage(error) };
    }
  }

  async streamChat(
    input: StreamChatInput,
    callbacks?: StreamChatCallbacks,
  ): Promise<StreamChatResult> {
    try {
      return await this.streamChatInternal(input, callbacks);
    } catch (error) {
      const normalized = isAbortError(error)
        ? new AiServiceError(errorMessage(error), 'aborted')
        : error instanceof Error
          ? error
          : new AiServiceError(errorMessage(error));
      callbacks?.onError?.(normalized);
      throw normalized;
    }
  }

  private async streamChatInternal(
    input: StreamChatInput,
    callbacks?: StreamChatCallbacks,
  ): Promise<StreamChatResult> {
    const profile = await this.resolveProfile(input.profileId);
    const apiKey = await this.requireApiKey(profile);
    const spec = this.adapter.buildChatRequest(profile, apiKey, input);
    const response = await this.fetchFn(spec.url, spec.init);
    if (!response.ok) {
      throw new AiGatewayError(response.status, await this.readBodySnippet(response));
    }

    const parser = new SseParser();
    let content = '';
    let reasoning = '';
    let finishReason: string | undefined;
    let model: string | undefined;
    let pendingContent = '';
    let pendingReasoning = '';
    let lastFlushAt = 0;

    const flush = (force: boolean): void => {
      const now = this.now();
      if (!force && now - lastFlushAt < this.streamFlushIntervalMs) {
        return;
      }
      if (pendingContent) {
        callbacks?.onContent?.(pendingContent);
        pendingContent = '';
      }
      if (pendingReasoning) {
        callbacks?.onReasoning?.(pendingReasoning);
        pendingReasoning = '';
      }
      lastFlushAt = now;
    };

    const consumePayload = (payload: string): boolean => {
      const delta = this.adapter.parseStreamPayload(payload);
      if (delta.error) {
        throw new AiServiceError(delta.error, 'stream_error');
      }
      if (delta.content) {
        content += delta.content;
        pendingContent += delta.content;
      }
      if (delta.reasoning) {
        reasoning += delta.reasoning;
        pendingReasoning += delta.reasoning;
      }
      if (delta.finishReason) {
        finishReason = delta.finishReason;
      }
      if (delta.model) {
        model = delta.model;
      }
      flush(false);
      return delta.done === true;
    };

    const reader = response.body?.getReader?.();
    if (reader) {
      const decoder = new TextDecoder();
      try {
        for (;;) {
          if (input.signal?.aborted) {
            throw new DOMException('The operation was aborted', 'AbortError');
          }
          const { done, value } = await reader.read();
          if (done) {
            break;
          }
          const text = decoder.decode(value, { stream: true });
          for (const payload of parser.push(text)) {
            if (consumePayload(payload)) {
              await reader.cancel().catch(() => undefined);
              flush(true);
              return this.finish(content, reasoning, finishReason, model, callbacks);
            }
          }
        }
        const tail = decoder.decode();
        if (tail) {
          for (const payload of parser.push(tail)) {
            consumePayload(payload);
          }
        }
        for (const payload of parser.flush()) {
          consumePayload(payload);
        }
      } finally {
        reader.releaseLock?.();
      }
    } else {
      const text = await response.text();
      // Mirror the reader path: stop consuming at [DONE] instead of
      // appending whatever trails it in the same payload.
      for (const payload of [...parser.push(text), ...parser.flush()]) {
        if (consumePayload(payload)) {
          break;
        }
      }
    }

    flush(true);
    return this.finish(content, reasoning, finishReason, model, callbacks);
  }

  private finish(
    content: string,
    reasoning: string,
    finishReason: string | undefined,
    model: string | undefined,
    callbacks?: StreamChatCallbacks,
  ): StreamChatResult {
    const result: StreamChatResult = {
      content,
      reasoning,
      ...(finishReason !== undefined ? { finishReason } : {}),
      ...(model !== undefined ? { model } : {}),
    };
    callbacks?.onDone?.(result);
    return result;
  }

  private async resolveProfile(profileId?: string): Promise<GatewayProfile> {
    const profiles = await this.deps.profiles.listProfiles();
    if (profileId !== undefined) {
      const found = profiles.find((profile) => profile.id === profileId);
      if (!found) {
        throw new AiServiceError(`Gateway profile not found: ${profileId}`);
      }
      return found;
    }
    const first = profiles[0];
    if (!first) {
      throw new AiServiceError('No gateway profile configured');
    }
    return first;
  }

  private async requireApiKey(profile: GatewayProfile): Promise<string> {
    const apiKey = await this.deps.secureStore.getItemAsync(profile.apiKeyRef);
    if (!apiKey) {
      throw new AiServiceError(
        `API key missing for gateway profile: ${profile.id}`,
        'missing_api_key',
      );
    }
    return apiKey;
  }

  private async readBodySnippet(response: Response): Promise<string> {
    try {
      const text = await response.text();
      return text.slice(0, 500);
    } catch {
      return '';
    }
  }
}
