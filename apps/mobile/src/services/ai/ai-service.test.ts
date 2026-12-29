import { describe, expect, it, vi } from 'vitest';

import type { GatewayProfile } from '@family-ai/plugin-sdk';

import { AIService, type GatewayProfileRepository } from './ai-service';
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
