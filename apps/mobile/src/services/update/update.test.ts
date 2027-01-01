import { describe, expect, it, vi } from 'vitest';

import type { KeyValueStoreAdapter } from '../storage/types';
import {
  compareVersionNames,
  decideUpdate,
  parseUpdateManifest,
  type UpdateManifest,
} from './update-manifest';
import { createUpdateService } from './update-service';

const SHA256 = 'a'.repeat(64);

function validManifestRaw(overrides: Record<string, unknown> = {}): unknown {
  return {
    versionCode: 42,
    versionName: 'v0.2.0',
    path: 'darkless456/family-ai-assistant/releases/download/v0.2.0/family-ai-assistant-v0.2.0-arm64-v8a.apk',
    sha256: SHA256.toUpperCase(),
    sizeBytes: 12345,
    minVersionCode: 10,
    changelog: '修复问题',
    ...overrides,
  };
}

function manifest(overrides: Partial<UpdateManifest> = {}): UpdateManifest {
  const parsed = parseUpdateManifest(validManifestRaw(overrides));
  if (!parsed) {
    throw new Error('fixture manifest must parse');
  }
  return parsed;
}

class MapStorage implements KeyValueStoreAdapter {
  readonly map = new Map<string, string>();
  async getAsync(key: string): Promise<string | null> {
    return this.map.get(key) ?? null;
  }
  async setAsync(key: string, value: string): Promise<void> {
    this.map.set(key, value);
  }
  async deleteAsync(key: string): Promise<void> {
    this.map.delete(key);
  }
  async getAllKeysAsync(): Promise<string[]> {
    return [...this.map.keys()];
  }
}

describe('parseUpdateManifest', () => {
  it('normalizes version name and sha256, and applies defaults', () => {
    const parsed = parseUpdateManifest(
      validManifestRaw({ minVersionCode: undefined, changelog: undefined }),
    );
    expect(parsed?.versionName).toBe('0.2.0');
    expect(parsed?.sha256).toBe(SHA256);
    expect(parsed?.minVersionCode).toBe(1);
    expect(parsed?.changelog).toBe('');
  });

  it('rejects malformed payloads', () => {
    expect(parseUpdateManifest(null)).toBeNull();
    expect(parseUpdateManifest('nope')).toBeNull();
    expect(parseUpdateManifest(validManifestRaw({ versionCode: 0 }))).toBeNull();
    expect(parseUpdateManifest(validManifestRaw({ versionCode: 1.5 }))).toBeNull();
    expect(parseUpdateManifest(validManifestRaw({ sha256: 'xyz' }))).toBeNull();
    expect(
      parseUpdateManifest(
        validManifestRaw({
          path: 'https://github.com/darkless456/family-ai-assistant/releases/download/v0.2.0/app.apk',
        }),
      ),
    ).toBeNull();
    expect(
      parseUpdateManifest(
        validManifestRaw({
          path: 'darkless456/family-ai-assistant/releases/download/v0.2.0/../app.apk',
        }),
      ),
    ).toBeNull();
    expect(
      parseUpdateManifest(
        validManifestRaw({
          path: 'darkless456/family-ai-assistant/releases/download/v0.2.0/notes.txt',
        }),
      ),
    ).toBeNull();
    expect(
      parseUpdateManifest(validManifestRaw({ sizeBytes: -1 })),
    ).toBeNull();
  });
});

describe('compareVersionNames', () => {
  it('compares numeric segments, not lexicographically', () => {
    expect(compareVersionNames('0.1.10', '0.1.3')).toBeGreaterThan(0);
    expect(compareVersionNames('v1.0.0', '1.0.0')).toBe(0);
    expect(compareVersionNames('0.9.9', '1.0.0')).toBeLessThan(0);
  });
});

describe('decideUpdate', () => {
  it('reports latest when the current build is not behind', () => {
    const m = manifest();
    expect(
      decideUpdate({ versionName: '0.2.0', versionCode: 42 }, m),
    ).toEqual({ kind: 'latest' });
    expect(
      decideUpdate({ versionName: '0.3.0', versionCode: 99 }, m),
    ).toEqual({ kind: 'latest' });
  });

  it('reports available for a newer build at or above minVersionCode', () => {
    const m = manifest();
    expect(
      decideUpdate({ versionName: '0.1.3', versionCode: 10 }, m).kind,
    ).toBe('available');
  });

  it('forces the upgrade when current is below minVersionCode', () => {
    const m = manifest({ minVersionCode: 20 });
    expect(
      decideUpdate({ versionName: '0.1.3', versionCode: 10 }, m).kind,
    ).toBe('forced');
    expect(
      decideUpdate({ versionName: '0.1.9', versionCode: 20 }, m).kind,
    ).toBe('available');
  });

  it('uses versionName as the tie-breaker for equal versionCodes', () => {
    const m = manifest({ versionName: '0.2.0' });
    expect(
      decideUpdate({ versionName: '0.1.9', versionCode: 42 }, m).kind,
    ).toBe('available');
  });
});

describe('createUpdateService', () => {
  const current = { versionName: '0.1.3', versionCode: 10 };

  function setup(fetchImpl: () => Promise<unknown>) {
    const storage = new MapStorage();
    const fetchManifest = vi.fn(fetchImpl);
    const service = createUpdateService({
      storage,
      getCurrentVersion: () => current,
      fetchManifest,
      now: () => 1_000_000,
    });
    return { storage, fetchManifest, service };
  }

  it('manual check always fetches; silent check is throttled', async () => {
    const { fetchManifest, service } = setup(async () => validManifestRaw());
    expect((await service.check()).status).toBe('available');
    expect((await service.check()).status).toBe('throttled');
    expect((await service.check({ manual: true })).status).toBe('available');
    expect(fetchManifest).toHaveBeenCalledTimes(2);
  });

  it('dismissed versions stay quiet on silent checks; manual checks still surface them', async () => {
    const { service } = setup(async () => validManifestRaw());
    await service.dismiss(42);
    expect((await service.check()).status).toBe('dismissed');
    expect((await service.check({ manual: true })).status).toBe('available');
  });

  it('forced updates ignore dismissal', async () => {
    const { service } = setup(async () =>
      validManifestRaw({ minVersionCode: 99 }),
    );
    await service.dismiss(42);
    expect((await service.check()).status).toBe('forced');
  });

  it('reports latest and error outcomes without throwing', async () => {
    const latest = setup(async () =>
      validManifestRaw({ versionCode: 5, versionName: '0.1.0' }),
    );
    expect((await latest.service.check({ manual: true })).status).toBe(
      'latest',
    );

    const failing = setup(async () => {
      throw new Error('network down');
    });
    const outcome = await failing.service.check({ manual: true });
    expect(outcome.status).toBe('error');
    if (outcome.status === 'error') {
      expect(outcome.message).toBe('network down');
    }

    const garbage = setup(async () => ({ nope: true }));
    expect((await garbage.service.check({ manual: true })).status).toBe(
      'error',
    );
  });
});
