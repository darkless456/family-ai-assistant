import { describe, expect, it, vi } from 'vitest';

import type { GatewayProfile, ModelInfo } from '@family-ai/plugin-sdk';

import {
  AIService,
  type GatewayModelCacheRepository,
  type GatewayProfileRepository,
} from './ai-service';
import { AiGatewayError, AiServiceError } from './types';
import type { SecureStoreAdapter } from '../storage/types';

const PROFILE: GatewayProfile = {
  id: 'gw-test',
  name: 'Test gateway',
  baseUrl: 'https://gateway.example',
  apiKeyRef: 'gateway_gw-test',
};

function makeService(fetchFn: typeof fetch, modelsTimeoutMs = 1_000): AIService {
  const profiles: GatewayProfileRepository = {
    listProfiles: async () => [PROFILE],
    saveProfile: async () => undefined,
    removeProfile: async () => undefined,
  };
  const secureStore: SecureStoreAdapter = {
    getItemAsync: async () => 'sk-test',
    setItemAsync: async () => undefined,
    deleteItemAsync: async () => undefined,
  };
  return new AIService({ profiles, secureStore, fetchFn, modelsTimeoutMs });
}

function abortError(): Error {
  const error = new Error('The operation was aborted');
  error.name = 'AbortError';
  return error;
}

describe('AIService.listModels', () => {
  it('parses model ids from the gateway response', async () => {
    const fetchFn = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        data: [
          { id: 'model-a', owned_by: 'vendor-a' },
          { id: 'model-b' },
          { notAnId: true },
        ],
      }),
    })) as unknown as typeof fetch;

    const models = await makeService(fetchFn).listModels(PROFILE.id);

    expect(models).toEqual([
      { id: 'model-a', ownedBy: 'vendor-a' },
      { id: 'model-b' },
    ]);
    const init = (fetchFn as ReturnType<typeof vi.fn>).mock.calls[0]?.[1] as {
      signal?: AbortSignal;
    };
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('times out instead of hanging when the gateway never responds', async () => {
    const fetchFn = ((_url: string, init?: { signal?: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(abortError()));
      })) as unknown as typeof fetch;

    await expect(
      makeService(fetchFn, 20).listModels(PROFILE.id),
    ).rejects.toThrow(/超时/);
  });

  it('clears the in-flight entry after a failure so a retry refetches', async () => {
    let calls = 0;
    const fetchFn = (async () => {
      calls += 1;
      if (calls === 1) {
        throw new Error('Network request failed');
      }
      return {
        ok: true,
        json: async () => ({ data: [{ id: 'model-a' }] }),
      };
    }) as unknown as typeof fetch;
    const service = makeService(fetchFn);

    await expect(service.listModels(PROFILE.id)).rejects.toThrow(
      'Network request failed',
    );
    await expect(service.listModels(PROFILE.id)).resolves.toEqual([
      { id: 'model-a' },
    ]);
    expect(calls).toBe(2);
  });
});

interface FullHarness {
  service: AIService;
  profiles: GatewayProfile[];
  secrets: Map<string, string>;
}

function makeModelCacheRepo(
  seed: Record<string, { fetchedAt: number; models: ModelInfo[] }> = {},
) {
  const store = new Map<string, { fetchedAt: number; models: ModelInfo[] }>(
    Object.entries(seed).map(([id, entry]) => [
      id,
      { fetchedAt: entry.fetchedAt, models: [...entry.models] },
    ]),
  );
  const repo: GatewayModelCacheRepository = {
    getModelCache: async (profileId) => {
      const entry = store.get(profileId);
      return entry
        ? { fetchedAt: entry.fetchedAt, models: [...entry.models] }
        : null;
    },
    saveModelCache: async (profileId, entry) => {
      store.set(profileId, {
        fetchedAt: entry.fetchedAt,
        models: [...entry.models],
      });
    },
    removeModelCache: async (profileId) => {
      store.delete(profileId);
    },
  };
  return { store, repo };
}

function makeFullService(
  fetchFn: typeof fetch,
  opts: {
    apiKey?: string | null;
    now?: () => number;
    modelCache?: GatewayModelCacheRepository;
    modelRefreshBackoffMs?: number;
  } = {},
): FullHarness {
  const profiles: GatewayProfile[] = [{ ...PROFILE }];
  const secrets = new Map<string, string>();
  if (opts.apiKey !== null) {
    secrets.set(PROFILE.apiKeyRef, opts.apiKey ?? 'sk-test');
  }
  const repo: GatewayProfileRepository = {
    listProfiles: async () => [...profiles],
    saveProfile: async (profile) => {
      profiles.push(profile);
    },
    removeProfile: async (id) => {
      const index = profiles.findIndex((p) => p.id === id);
      if (index >= 0) {
        profiles.splice(index, 1);
      }
    },
  };
  const secureStore: SecureStoreAdapter = {
    getItemAsync: async (key) => secrets.get(key) ?? null,
    setItemAsync: async (key, value) => {
      secrets.set(key, value);
    },
    deleteItemAsync: async (key) => {
      secrets.delete(key);
    },
  };
  const service = new AIService({
    profiles: repo,
    secureStore,
    fetchFn,
    now: opts.now,
    modelsTimeoutMs: 1_000,
    streamFlushIntervalMs: 0,
    ...(opts.modelCache ? { modelCache: opts.modelCache } : {}),
    ...(opts.modelRefreshBackoffMs !== undefined
      ? { modelRefreshBackoffMs: opts.modelRefreshBackoffMs }
      : {}),
  });
  return { service, profiles, secrets };
}

const okModelsFetch = (models: unknown[] = [{ id: 'model-a' }]) =>
  vi.fn(async () => ({
    ok: true,
    json: async () => ({ data: models }),
  })) as unknown as typeof fetch;

describe('AIService.createProfile/deleteProfile', () => {
  it('stores the key in SecureStore and returns a secret-free profile', async () => {
    const { service, profiles, secrets } = makeFullService(okModelsFetch());
    const created = await service.createProfile({
      name: 'Mine',
      baseUrl: 'https://gw.example',
      apiKey: 'sk-live',
      customHeaders: { 'X-Org': 'acme' },
    });

    expect(created.name).toBe('Mine');
    expect(created.apiKeyRef).toBe(`gateway_${created.id}`);
    expect(created.customHeaders).toEqual({ 'X-Org': 'acme' });
    expect(created).not.toHaveProperty('apiKey');
    expect(secrets.get(created.apiKeyRef)).toBe('sk-live');
    expect(profiles.some((p) => p.id === created.id)).toBe(true);
  });

  it('rejects an empty API key without persisting anything', async () => {
    const { service, profiles, secrets } = makeFullService(okModelsFetch());
    await expect(
      service.createProfile({ name: 'X', baseUrl: 'https://gw.example', apiKey: '' }),
    ).rejects.toBeInstanceOf(AiServiceError);
    expect(profiles).toHaveLength(1);
    expect(secrets.size).toBe(1);
  });

  it('deleteProfile removes the profile, its key and its model cache', async () => {
    const fetchFn = okModelsFetch();
    const { service, profiles, secrets } = makeFullService(fetchFn);

    await service.listModels(PROFILE.id); // prime the cache
    await service.deleteProfile(PROFILE.id);

    expect(profiles.find((p) => p.id === PROFILE.id)).toBeUndefined();
    expect(secrets.has(PROFILE.apiKeyRef)).toBe(false);

    // Re-adding a profile with the same id must refetch, not serve cache.
    profiles.push({ ...PROFILE });
    secrets.set(PROFILE.apiKeyRef, 'sk-test');
    await service.listModels(PROFILE.id);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});

describe('AIService.listModels resolution and caching', () => {
  it('serves the cache within the TTL and revalidates stale entries in the background', async () => {
    let now = 1_000_000;
    const fetchFn = okModelsFetch();
    const { service } = makeFullService(fetchFn, { now: () => now });

    await service.listModels(PROFILE.id);
    await service.listModels(PROFILE.id);
    expect(fetchFn).toHaveBeenCalledTimes(1);

    now += 5 * 60 * 1000 + 1;
    // SWR: the stale list resolves immediately; the refresh runs behind it.
    await expect(service.listModels(PROFILE.id)).resolves.toEqual([
      { id: 'model-a' },
    ]);
    // refreshModels joins the background request (or reads the renewed cache).
    await expect(service.refreshModels(PROFILE.id)).resolves.toEqual([
      { id: 'model-a' },
    ]);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('deduplicates concurrent requests for the same profile', async () => {
    // The Promise executor runs synchronously, so `release` is set below.
    let release!: (value: unknown) => void;
    const gate = new Promise<unknown>((resolve) => {
      release = resolve;
    });
    const fetchFn = vi.fn(
      async () =>
        (await gate) as {
          ok: boolean;
          json: () => Promise<{ data: unknown[] }>;
        },
    ) as unknown as typeof fetch;
    const { service } = makeFullService(fetchFn);

    const first = service.listModels(PROFILE.id);
    const second = service.listModels(PROFILE.id);
    release({ ok: true, json: async () => ({ data: [{ id: 'model-a' }] }) });

    await expect(first).resolves.toEqual([{ id: 'model-a' }]);
    await expect(second).resolves.toEqual([{ id: 'model-a' }]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('reports unknown profiles, missing profiles and missing keys', async () => {
    const fetchFn = okModelsFetch();
    const { service, profiles } = makeFullService(fetchFn);
    await expect(service.listModels('nope')).rejects.toThrow(/not found: nope/);
    expect(fetchFn).not.toHaveBeenCalled();

    profiles.length = 0;
    await expect(service.listModels()).rejects.toThrow(/No gateway profile/);

    const noKey = makeFullService(okModelsFetch(), { apiKey: null });
    const error = await noKey.service
      .listModels(PROFILE.id)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiServiceError);
    expect((error as AiServiceError).code).toBe('missing_api_key');
  });

  it('surfaces gateway HTTP errors with status and body snippet', async () => {
    const fetchFn = vi.fn(async () => ({
      ok: false,
      status: 401,
      text: async () => 'invalid api key',
    })) as unknown as typeof fetch;
    const { service } = makeFullService(fetchFn);
    const error = await service.listModels(PROFILE.id).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiGatewayError);
    expect((error as AiGatewayError).status).toBe(401);
    expect((error as AiGatewayError).body).toContain('invalid api key');
  });
});

describe('AIService persistent stale-while-revalidate model cache', () => {
  it('hydrates from the persistent cache across instances and persists the revalidation', async () => {
    const now = 1_000_000;
    const { store, repo } = makeModelCacheRepo({
      [PROFILE.id]: { fetchedAt: now - 10 * 60 * 1000, models: [{ id: 'old' }] },
    });
    const fetchFn = okModelsFetch([{ id: 'new' }]);
    const { service } = makeFullService(fetchFn, {
      now: () => now,
      modelCache: repo,
    });

    // Stale persistent entry: served instantly, refreshed behind it.
    await expect(service.listModels(PROFILE.id)).resolves.toEqual([{ id: 'old' }]);
    await expect(service.refreshModels(PROFILE.id)).resolves.toEqual([
      { id: 'new' },
    ]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(store.get(PROFILE.id)).toEqual({
      fetchedAt: now,
      models: [{ id: 'new' }],
    });
  });

  it('refreshModels without force respects the fresh window; force bypasses it', async () => {
    const now = 1_000_000;
    const fetchFn = okModelsFetch();
    const { service } = makeFullService(fetchFn, { now: () => now });

    await service.listModels(PROFILE.id);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await service.refreshModels(PROFILE.id);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await service.refreshModels(PROFILE.id, { force: true });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('keeps the stale list when refreshing fails, backs off, and lets force retry', async () => {
    const now = 1_000_000;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetchFn = vi.fn(async () => {
      await gate;
      throw new Error('gateway down');
    }) as unknown as typeof fetch;
    const { repo } = makeModelCacheRepo({
      [PROFILE.id]: { fetchedAt: now - 10 * 60 * 1000, models: [{ id: 'old' }] },
    });
    const { service } = makeFullService(fetchFn, {
      now: () => now,
      modelCache: repo,
      modelRefreshBackoffMs: 60_000,
    });

    // Stale list resolves immediately; the background refresh is gated.
    await expect(service.listModels(PROFILE.id)).resolves.toEqual([{ id: 'old' }]);
    const joined = service.refreshModels(PROFILE.id);
    release();
    await expect(joined).rejects.toThrow('gateway down');
    expect(fetchFn).toHaveBeenCalledTimes(1);

    // Backoff: reopening the picker must not hammer the gateway again.
    await expect(service.listModels(PROFILE.id)).resolves.toEqual([{ id: 'old' }]);
    expect(fetchFn).toHaveBeenCalledTimes(1);

    // Manual force bypasses backoff; the stale list survives the failure.
    await expect(
      service.refreshModels(PROFILE.id, { force: true }),
    ).rejects.toThrow('gateway down');
    expect(fetchFn).toHaveBeenCalledTimes(2);
    await expect(service.listModels(PROFILE.id)).resolves.toEqual([{ id: 'old' }]);
  });

  it('deleteProfile removes the persistent entry', async () => {
    const now = 1_000_000;
    const { store, repo } = makeModelCacheRepo({
      [PROFILE.id]: { fetchedAt: now, models: [{ id: 'model-a' }] },
    });
    const fetchFn = okModelsFetch();
    const { service } = makeFullService(fetchFn, {
      now: () => now,
      modelCache: repo,
    });

    await service.listModels(PROFILE.id); // hydrates the fresh entry, no fetch
    expect(fetchFn).not.toHaveBeenCalled();
    await service.deleteProfile(PROFILE.id);
    expect(store.has(PROFILE.id)).toBe(false);
  });

  it('a fetch completing after deleteProfile does not resurrect the cache', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetchFn = vi.fn(async () => {
      await gate;
      return { ok: true, json: async () => ({ data: [{ id: 'model-a' }] }) };
    }) as unknown as typeof fetch;
    const { store, repo } = makeModelCacheRepo();
    const { service, profiles, secrets } = makeFullService(fetchFn, {
      modelCache: repo,
    });

    const pending = service.listModels(PROFILE.id);
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(1));
    await service.deleteProfile(PROFILE.id);
    release();
    await expect(pending).resolves.toEqual([{ id: 'model-a' }]);
    expect(store.has(PROFILE.id)).toBe(false);

    // Re-adding a profile with the same id must refetch, not serve cache.
    profiles.push({ ...PROFILE });
    secrets.set(PROFILE.apiKeyRef, 'sk-test');
    await service.listModels(PROFILE.id);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(store.get(PROFILE.id)?.models).toEqual([{ id: 'model-a' }]);
  });

  it('testConnection bypasses a fresh cache instead of reporting stale success', async () => {
    const now = 1_000_000;
    const { repo } = makeModelCacheRepo({
      [PROFILE.id]: { fetchedAt: now, models: [{ id: 'old' }] },
    });
    const fetchFn = okModelsFetch([{ id: 'new' }]);
    const { service } = makeFullService(fetchFn, {
      now: () => now,
      modelCache: repo,
    });

    await expect(service.listModels(PROFILE.id)).resolves.toEqual([{ id: 'old' }]);
    expect(fetchFn).not.toHaveBeenCalled();
    await expect(service.testConnection(PROFILE.id)).resolves.toEqual({
      ok: true,
      latencyMs: 0,
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});

describe('AIService.testConnection', () => {
  it('reports success with measured latency', async () => {
    let now = 5_000;
    const fetchFn = vi.fn(async () => {
      now += 42;
      return { ok: true, json: async () => ({ data: [] }) };
    }) as unknown as typeof fetch;
    const { service } = makeFullService(fetchFn, { now: () => now });
    await expect(service.testConnection(PROFILE.id)).resolves.toEqual({
      ok: true,
      latencyMs: 42,
    });
  });

  it('returns ok:false instead of throwing on failure', async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error('Network request failed');
    }) as unknown as typeof fetch;
    const { service } = makeFullService(fetchFn);
    await expect(service.testConnection(PROFILE.id)).resolves.toEqual({
      ok: false,
      error: 'Network request failed',
    });
  });
});

function sseTextResponse(text: string): Response {
  return {
    ok: true,
    status: 200,
    body: undefined,
    text: async () => text,
    json: async () => ({}),
  } as unknown as Response;
}

function chatFetch(response: Response) {
  return vi.fn(async () => response) as unknown as typeof fetch;
}

describe('AIService.streamChat', () => {
  const input = {
    profileId: PROFILE.id,
    model: 'model-a',
    messages: [{ role: 'user' as const, content: '你好' }],
  };

  it('assembles content/reasoning/finish state from an SSE stream', async () => {
    const payload = [
      'data: {"model":"model-a","choices":[{"delta":{"reasoning_content":"想","content":"你"}}]}',
      '',
      'data: {"choices":[{"delta":{"content":"好"},"finish_reason":"stop"}]}',
      '',
      'data: [DONE]',
      '',
      '',
    ].join('\n');
    const { service } = makeFullService(chatFetch(sseTextResponse(payload)));
    const chunks: string[] = [];
    const reasons: string[] = [];
    const done = vi.fn();

    const result = await service.streamChat(input, {
      onContent: (d) => chunks.push(d),
      onReasoning: (d) => reasons.push(d),
      onDone: done,
    });

    expect(result).toEqual({
      content: '你好',
      reasoning: '想',
      finishReason: 'stop',
      model: 'model-a',
    });
    expect(chunks.join('')).toBe('你好');
    expect(reasons.join('')).toBe('想');
    expect(done).toHaveBeenCalledWith(result);
  });

  it('stops consuming at [DONE] on the text path (reader-path parity)', async () => {
    const payload = [
      'data: {"choices":[{"delta":{"content":"A"}}]}',
      '',
      'data: [DONE]',
      '',
      'data: {"choices":[{"delta":{"content":"B"}}]}',
      '',
      '',
    ].join('\n');
    const { service } = makeFullService(chatFetch(sseTextResponse(payload)));

    const result = await service.streamChat(input);
    expect(result.content).toBe('A');
  });

  it('reads chunked streams split mid-line via the reader path', async () => {
    const encoder = new TextEncoder();
    const full =
      'data: {"choices":[{"delta":{"content":"A"}}]}\n\ndata: [DONE]\n\n';
    const chunks = [full.slice(0, 10), full.slice(10, 25), full.slice(25)];
    let index = 0;
    const response = {
      ok: true,
      status: 200,
      body: {
        getReader: () => ({
          read: async () =>
            index < chunks.length
              ? { done: false, value: encoder.encode(chunks[index++] ?? '') }
              : { done: true, value: undefined },
          cancel: async () => undefined,
          releaseLock: () => undefined,
        }),
      },
      text: async () => {
        throw new Error('text() must not be used on the reader path');
      },
    } as unknown as Response;
    const { service } = makeFullService(chatFetch(response));

    const result = await service.streamChat(input);
    expect(result.content).toBe('A');
  });

  it('maps gateway HTTP errors and notifies onError', async () => {
    const response = {
      ok: false,
      status: 500,
      body: undefined,
      text: async () => 'upstream exploded',
    } as unknown as Response;
    const { service } = makeFullService(chatFetch(response));
    const onError = vi.fn();

    const error = await service
      .streamChat(input, { onError })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AiGatewayError);
    expect((error as AiGatewayError).status).toBe(500);
    expect(onError).toHaveBeenCalledWith(error);
  });

  it('turns in-stream gateway errors into a stream_error', async () => {
    const payload = 'data: {"error":{"message":"model overloaded"}}\n\n';
    const { service } = makeFullService(chatFetch(sseTextResponse(payload)));
    const onError = vi.fn();

    const error = await service
      .streamChat(input, { onError })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AiServiceError);
    expect((error as AiServiceError).code).toBe('stream_error');
    expect((error as Error).message).toBe('model overloaded');
    expect(onError).toHaveBeenCalledWith(error);
  });

  it('normalizes aborts to code aborted and notifies onError', async () => {
    const fetchFn = vi.fn(async () => {
      throw abortError();
    }) as unknown as typeof fetch;
    const { service } = makeFullService(fetchFn);
    const onError = vi.fn();

    const error = await service
      .streamChat(input, { onError })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AiServiceError);
    expect((error as AiServiceError).code).toBe('aborted');
    expect(onError).toHaveBeenCalledWith(error);
  });

  it('reports profile resolution failures through onError too', async () => {
    const { service } = makeFullService(okModelsFetch());
    const onError = vi.fn();
    await expect(
      service.streamChat({ ...input, profileId: 'gone' }, { onError }),
    ).rejects.toThrow(/not found: gone/);
    expect(onError).toHaveBeenCalledTimes(1);
  });
});
