import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Host bootstrap is exercised through getHost() with the platform adapters,
// host core and plugin registry mocked: env-gateway seeding, builtin plugin
// registration and the memoized-singleton contract are the logic under test.

const h = vi.hoisted(() => {
  const ai = {
    getProfiles: vi.fn(async () => [] as Array<{ baseUrl: string }>),
    createProfile: vi.fn(
      async () =>
        ({ id: 'gw-new', name: 'x', baseUrl: 'x', apiKeyRef: 'k' }),
    ),
  };
  const core = {
    services: { ai },
    registerPlugin: vi.fn<(plugin: unknown) => void>(() => undefined),
    grantPermissions: vi.fn<(id: string, perms: string[]) => Promise<unknown[]>>(async () => []),
    enablePlugin: vi.fn<(id: string) => Promise<void>>(async () => undefined),
  };
  return {
    ai,
    core,
    createSqlAdapter: vi.fn(async () => ({ execAsync: async () => undefined })),
    createKeyValueAdapter: vi.fn(() => ({})),
    secureStoreAdapter: {},
    createFileServiceDeps: vi.fn(() => ({})),
    createHostCore: vi.fn(async () => core),
  };
});

vi.mock('../platform/adapters', () => ({
  createSqlAdapter: h.createSqlAdapter,
  createKeyValueAdapter: h.createKeyValueAdapter,
  secureStoreAdapter: h.secureStoreAdapter,
  createFileServiceDeps: h.createFileServiceDeps,
}));

vi.mock('../core', () => ({
  createHostCore: h.createHostCore,
}));

vi.mock('./plugins', () => ({
  builtinPlugins: [
    { manifest: { id: 'plugin-good', permissions: ['ai.use', 'files.read'] } },
    { manifest: { id: 'plugin-bad', permissions: [] } },
  ],
}));

type BootstrapModule = typeof import('./bootstrap');

const ENV_KEYS = [
  'EXPO_PUBLIC_AI_API_BASE_URL',
  'EXPO_PUBLIC_AI_API_KEY',
] as const;
let savedEnv: Record<string, string | undefined>;

async function loadBootstrap(): Promise<BootstrapModule> {
  vi.resetModules();
  return import('./bootstrap');
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(h.ai.getProfiles).mockResolvedValue([]);
  vi.mocked(h.createHostCore).mockResolvedValue(h.core);
  vi.mocked(h.createSqlAdapter).mockResolvedValue({
    execAsync: async () => undefined,
  } as never);
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const key of ENV_KEYS) {
    delete process.env[key];
  }
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = savedEnv[key];
    }
  }
  vi.restoreAllMocks();
});

describe('getHost', () => {
  it('builds the core once and memoizes the singleton', async () => {
    const { getHost } = await loadBootstrap();
    const first = await getHost();
    const second = await getHost();
    expect(second).toBe(first);
    expect(h.createHostCore).toHaveBeenCalledTimes(1);
    expect(h.createSqlAdapter).toHaveBeenCalledTimes(1);
    expect(h.createHostCore).toHaveBeenCalledWith({
      db: expect.anything(),
      keyValue: expect.anything(),
      secureStore: h.secureStoreAdapter,
      fileService: expect.anything(),
    });
  });

  it('clears the memo after a failed bootstrap so a retry can succeed', async () => {
    vi.mocked(h.createSqlAdapter)
      .mockRejectedValueOnce(new Error('sqlite unavailable'))
      .mockResolvedValue({ execAsync: async () => undefined } as never);
    const { getHost } = await loadBootstrap();

    await expect(getHost()).rejects.toThrow('sqlite unavailable');
    const core = await getHost();
    expect(core).toBe(h.core);
    expect(h.createSqlAdapter).toHaveBeenCalledTimes(2);
  });

  it('grants declared permissions and enables each builtin plugin', async () => {
    const { getHost } = await loadBootstrap();
    await getHost();

    expect(h.core.registerPlugin).toHaveBeenCalledTimes(2);
    expect(h.core.grantPermissions).toHaveBeenCalledWith('plugin-good', [
      'ai.use',
      'files.read',
    ]);
    expect(h.core.grantPermissions).toHaveBeenCalledWith('plugin-bad', []);
    expect(h.core.enablePlugin).toHaveBeenCalledWith('plugin-good');
    expect(h.core.enablePlugin).toHaveBeenCalledWith('plugin-bad');
  });

  it('keeps bootstrapping when one plugin fails to enable', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(h.core.enablePlugin).mockImplementation(async (id: string) => {
      if (id === 'plugin-bad') {
        throw new Error('missing permission');
      }
    });
    const { getHost } = await loadBootstrap();

    await expect(getHost()).resolves.toBe(h.core);
    expect(warn).toHaveBeenCalledWith(
      'Failed to enable plugin "plugin-bad":',
      'missing permission',
    );
  });
});

describe('env gateway seeding', () => {
  it('does not seed when env vars are absent or blank', async () => {
    process.env.EXPO_PUBLIC_AI_API_BASE_URL = '  ';
    process.env.EXPO_PUBLIC_AI_API_KEY = 'sk-x';
    const { getHost } = await loadBootstrap();
    await getHost();
    expect(h.ai.createProfile).not.toHaveBeenCalled();

    delete process.env.EXPO_PUBLIC_AI_API_BASE_URL;
    delete process.env.EXPO_PUBLIC_AI_API_KEY;
  });

  it('seeds a trimmed, slash-normalized profile when none matches', async () => {
    process.env.EXPO_PUBLIC_AI_API_BASE_URL = ' https://gw.example.com/v1/ ';
    process.env.EXPO_PUBLIC_AI_API_KEY = ' sk-123 ';
    const { getHost } = await loadBootstrap();
    await getHost();

    expect(h.ai.createProfile).toHaveBeenCalledTimes(1);
    expect(h.ai.createProfile).toHaveBeenCalledWith({
      name: '默认网关（env）',
      baseUrl: 'https://gw.example.com/v1',
      apiKey: 'sk-123',
    });
  });

  it('skips seeding when a profile with the same base URL exists', async () => {
    process.env.EXPO_PUBLIC_AI_API_BASE_URL = 'https://gw.example.com/v1';
    process.env.EXPO_PUBLIC_AI_API_KEY = 'sk-123';
    vi.mocked(h.ai.getProfiles).mockResolvedValue([
      { baseUrl: 'https://gw.example.com/v1/' },
    ]);
    const { getHost } = await loadBootstrap();
    await getHost();

    expect(h.ai.createProfile).not.toHaveBeenCalled();
  });
});

describe('getHost concurrency and seed short-circuit', () => {
  it('concurrent calls share one in-flight bootstrap', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.mocked(h.createHostCore).mockImplementation(async () => {
      await gate;
      return h.core;
    });
    const { getHost } = await loadBootstrap();

    const p1 = getHost();
    const p2 = getHost();
    expect(p2).toBe(p1);
    release();
    await expect(p1).resolves.toBe(h.core);
    expect(h.createHostCore).toHaveBeenCalledTimes(1);
  });

  it('retries after createHostCore rejects', async () => {
    vi.mocked(h.createHostCore)
      .mockRejectedValueOnce(new Error('core boom'))
      .mockResolvedValue(h.core);
    const { getHost } = await loadBootstrap();

    await expect(getHost()).rejects.toThrow('core boom');
    await expect(getHost()).resolves.toBe(h.core);
    expect(h.createSqlAdapter).toHaveBeenCalledTimes(2);
  });

  it('does not even list profiles when only one env var is set', async () => {
    process.env.EXPO_PUBLIC_AI_API_BASE_URL = 'https://gw.example.com';
    const { getHost } = await loadBootstrap();
    await getHost();
    expect(h.ai.getProfiles).not.toHaveBeenCalled();
    expect(h.ai.createProfile).not.toHaveBeenCalled();
  });

  it('a failing seed aborts bootstrap before plugins register', async () => {
    process.env.EXPO_PUBLIC_AI_API_BASE_URL = 'https://gw.example.com';
    process.env.EXPO_PUBLIC_AI_API_KEY = 'sk-1';
    vi.mocked(h.ai.getProfiles).mockRejectedValue(new Error('repo down'));
    const { getHost } = await loadBootstrap();

    await expect(getHost()).rejects.toThrow('repo down');
    expect(h.core.registerPlugin).not.toHaveBeenCalled();
  });
});
