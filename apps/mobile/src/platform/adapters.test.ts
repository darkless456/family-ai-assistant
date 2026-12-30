import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { StoredAttachment } from '../services/files/types';
import type { SqlDatabaseAdapter } from '../services/storage/types';

// ---------------------------------------------------------------------------
// Native-module mocks (hoisted so vi.mock factories can reference them).
// `adapters.ts` binds expo / MMKV primitives at module scope; every native
// call is recorded here and stubbed per test.
// ---------------------------------------------------------------------------

const h = vi.hoisted(() => {
  const fileCopies: Array<{ from: string; toUri: string; options: unknown }> =
    [];
  const directoryCreates: Array<{ uri: string; options: unknown }> = [];

  class MockDirectory {
    readonly uri: string;
    constructor(parent: string | MockDirectory, ...segments: string[]) {
      const base = typeof parent === 'string' ? parent : parent.uri;
      this.uri = segments.length > 0 ? `${base}/${segments.join('/')}` : base;
    }
    create(options: unknown): void {
      directoryCreates.push({ uri: this.uri, options });
    }
  }

  class MockFile {
    readonly uri: string;
    constructor(pathOrDir: string | MockDirectory, name?: string) {
      this.uri =
        typeof pathOrDir === 'string'
          ? pathOrDir
          : `${pathOrDir.uri}/${name ?? ''}`;
    }
    async base64(): Promise<string> {
      return impls.fileBase64(this.uri);
    }
    async copy(
      destination: MockFile,
      options: unknown,
    ): Promise<void> {
      fileCopies.push({ from: this.uri, toUri: destination.uri, options });
    }
  }

  const impls = {
    fileBase64: (uri: string): Promise<string> => {
      impls.lastReadUri = uri;
      return Promise.resolve('QkFTRTY0');
    },
    lastReadUri: '',
  };

  const db = {
    execAsync: vi.fn<(source: string) => Promise<void>>(async () => undefined),
    runAsync: vi.fn<
      (source: string, args?: unknown) => Promise<{ changes: number; lastInsertRowId: number }>
    >(async () => ({ changes: 1, lastInsertRowId: 7 })),
    getFirstAsync: vi.fn<(source: string, args?: unknown) => Promise<unknown>>(async () => null),
    getAllAsync: vi.fn<(source: string, args?: unknown) => Promise<unknown[]>>(async () => []),
  };

  const mmkvInstances: Array<Map<string, string>> = [];

  return {
    fileCopies,
    directoryCreates,
    impls,
    MockDirectory,
    MockFile,
    db,
    mmkvInstances,
    digestStringAsync: vi.fn(async () => 'digest-value'),
    getDocumentAsync: vi.fn(async () => ({ canceled: true, assets: [] })),
    manipulateAsync: vi.fn(async () => ({ uri: 'file:///cache/out.jpg', width: 10, height: 10 })),
    requestMediaLibraryPermissionsAsync: vi.fn(async () => ({ granted: true })),
    launchImageLibraryAsync: vi.fn(async () => ({ canceled: true, assets: [] })),
    secureGet: vi.fn(async (): Promise<string | null> => null),
    secureSet: vi.fn(async () => undefined),
    secureDelete: vi.fn(async () => undefined),
    openDatabaseAsync: vi.fn(async () => db),
    createMMKV: vi.fn(() => {
      const data = new Map<string, string>();
      mmkvInstances.push(data);
      return {
        getString: (key: string) => data.get(key),
        set: (key: string, value: string) => {
          data.set(key, value);
        },
        remove: (key: string) => {
          data.delete(key);
        },
        getAllKeys: () => [...data.keys()],
      };
    }),
  };
});

vi.mock('expo-crypto', () => ({
  digestStringAsync: h.digestStringAsync,
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
}));
vi.mock('expo-document-picker', () => ({
  getDocumentAsync: h.getDocumentAsync,
}));
vi.mock('expo-file-system', () => ({
  Directory: h.MockDirectory,
  File: h.MockFile,
  Paths: { document: 'file:///docs' },
}));
vi.mock('expo-image-manipulator', () => ({
  manipulateAsync: h.manipulateAsync,
  SaveFormat: { JPEG: 'jpeg' },
}));
vi.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync:
    h.requestMediaLibraryPermissionsAsync,
  launchImageLibraryAsync: h.launchImageLibraryAsync,
}));
vi.mock('expo-secure-store', () => ({
  getItemAsync: h.secureGet,
  setItemAsync: h.secureSet,
  deleteItemAsync: h.secureDelete,
}));
vi.mock('expo-sqlite', () => ({
  openDatabaseAsync: h.openDatabaseAsync,
}));
vi.mock('react-native-mmkv', () => ({
  createMMKV: h.createMMKV,
}));

import {
  createFileServiceDeps,
  createKeyValueAdapter,
  createSqlAdapter,
  secureStoreAdapter,
} from './adapters';


/** createFileServiceDeps with every optional adapter asserted present. */
function fileDeps() {
  const deps = createFileServiceDeps(
    h.db as unknown as SqlDatabaseAdapter,
  );
  if (!deps.pickers || !deps.compressor || !deps.reader || !deps.storer || !deps.hasher) {
    throw new Error('createFileServiceDeps did not wire all adapters');
  }
  return {
    ...deps,
    pickers: deps.pickers,
    compressor: deps.compressor,
    reader: deps.reader,
    hasher: deps.hasher,
    storer: deps.storer,
  };
}

function resetMocks(): void {
  for (const mock of [
    h.digestStringAsync,
    h.getDocumentAsync,
    h.manipulateAsync,
    h.requestMediaLibraryPermissionsAsync,
    h.launchImageLibraryAsync,
    h.secureGet,
    h.secureSet,
    h.secureDelete,
    h.openDatabaseAsync,
    h.createMMKV,
    h.db.execAsync,
    h.db.runAsync,
    h.db.getFirstAsync,
    h.db.getAllAsync,
  ]) {
    vi.mocked(mock).mockClear();
  }
  h.fileCopies.length = 0;
  h.directoryCreates.length = 0;
  h.mmkvInstances.length = 0;
  h.impls.fileBase64 = () => Promise.resolve('QkFTRTY0');
  // mockClear keeps per-test mockResolvedValue overrides; restore defaults.
  vi.mocked(h.requestMediaLibraryPermissionsAsync).mockResolvedValue({
    granted: true,
  });
  vi.mocked(h.launchImageLibraryAsync).mockResolvedValue({
    canceled: true,
    assets: [],
  });
  vi.mocked(h.getDocumentAsync).mockResolvedValue({
    canceled: true,
    assets: [],
  });
  vi.mocked(h.manipulateAsync).mockResolvedValue({
    uri: 'file:///cache/out.jpg',
    width: 10,
    height: 10,
  });
  vi.mocked(h.digestStringAsync).mockResolvedValue('digest-value');
  vi.mocked(h.openDatabaseAsync).mockResolvedValue(h.db);
  vi.mocked(h.secureGet).mockResolvedValue(null);
  vi.mocked(h.db.getFirstAsync).mockResolvedValue(null);
  vi.mocked(h.db.getAllAsync).mockResolvedValue([]);
  vi.mocked(h.db.runAsync).mockResolvedValue({
    changes: 1,
    lastInsertRowId: 7,
  });
}

beforeEach(resetMocks);

function attachment(
  partial?: Partial<StoredAttachment>,
): StoredAttachment {
  return {
    id: 'att-1',
    kind: 'image',
    mime: 'image/jpeg',
    size: 42,
    localPath: 'file:///docs/attachments/image/a.jpg',
    hash: 'abc123',
    createdAt: 1,
    ...partial,
  };
}

describe('createSqlAdapter bindParams', () => {
  it('opens the app database and forwards calls with bound args', async () => {
    const adapter = await createSqlAdapter();
    expect(h.openDatabaseAsync).toHaveBeenCalledWith(
      'family-ai-assistant.db',
    );

    await adapter.execAsync('CREATE TABLE t (id TEXT);');
    expect(h.db.execAsync).toHaveBeenCalledWith('CREATE TABLE t (id TEXT);');

    await adapter.runAsync('no params');
    await adapter.runAsync('array params', ['a', 2, null]);
    await adapter.runAsync('scalar param', 'one' as never);
    await adapter.runAsync('object param', { named: 'value' });
    expect(h.db.runAsync.mock.calls).toEqual([
      ['no params', []],
      ['array params', ['a', 2, null]],
      ['scalar param', ['one']],
      ['object param', [{ named: 'value' }]],
    ]);
  });

  it('passes param-less and array getFirst/getAll through', async () => {
    const adapter = await createSqlAdapter();
    vi.mocked(h.db.getFirstAsync).mockResolvedValueOnce({ payload: '{}' });
    vi.mocked(h.db.getAllAsync).mockResolvedValueOnce([{ id: 1 }]);

    await expect(adapter.getFirstAsync('q1')).resolves.toEqual({
      payload: '{}',
    });
    await expect(adapter.getAllAsync('q2', [9])).resolves.toEqual([{ id: 1 }]);
    expect(h.db.getFirstAsync).toHaveBeenCalledWith('q1', []);
    expect(h.db.getAllAsync).toHaveBeenCalledWith('q2', [9]);
  });
});

describe('createKeyValueAdapter (MMKV)', () => {
  it('creates the named store and maps CRUD, missing keys to null', async () => {
    const kv = createKeyValueAdapter();
    expect(h.createMMKV).toHaveBeenCalledWith({
      id: 'family-ai-assistant',
    });

    await expect(kv.getAsync('missing')).resolves.toBeNull();
    await kv.setAsync('k1', 'v1');
    await kv.setAsync('k2', 'v2');
    await expect(kv.getAsync('k1')).resolves.toBe('v1');
    await expect(kv.getAllKeysAsync()).resolves.toEqual(['k1', 'k2']);

    await kv.deleteAsync('k1');
    await expect(kv.getAsync('k1')).resolves.toBeNull();
    await expect(kv.getAllKeysAsync()).resolves.toEqual(['k2']);
  });
});

describe('secureStoreAdapter', () => {
  it('forwards get/set/delete verbatim', async () => {
    vi.mocked(h.secureGet).mockResolvedValueOnce('secret');
    await expect(secureStoreAdapter.getItemAsync('api-key')).resolves.toBe(
      'secret',
    );
    await secureStoreAdapter.setItemAsync('api-key', 'sk-1');
    await secureStoreAdapter.deleteItemAsync('api-key');
    expect(h.secureSet).toHaveBeenCalledWith('api-key', 'sk-1');
    expect(h.secureDelete).toHaveBeenCalledWith('api-key');
  });
});

describe('SqlAttachmentStore (via createFileServiceDeps)', () => {
  const fakeDb = h.db as unknown as SqlDatabaseAdapter;

  it('save creates the table once and upserts by hash', async () => {
    const { store } = createFileServiceDeps(fakeDb);
    const att = attachment();

    await store.save(att);
    await store.save(attachment({ id: 'att-2' }));

    expect(h.db.execAsync).toHaveBeenCalledTimes(1);
    expect(h.db.execAsync.mock.calls[0][0]).toContain(
      'CREATE TABLE IF NOT EXISTS attachments',
    );
    expect(h.db.execAsync.mock.calls[0][0]).toContain('hash TEXT NOT NULL UNIQUE');
    expect(h.db.runAsync).toHaveBeenCalledTimes(2);
    const [, params] = h.db.runAsync.mock.calls[0];
    expect(params).toEqual(['att-1', 'abc123', JSON.stringify(att)]);
    expect(h.db.runAsync.mock.calls[0][0]).toContain('ON CONFLICT(hash)');
  });

  it('a failed table init is retried on the next save, not memoized', async () => {
    const { store } = createFileServiceDeps(fakeDb);
    vi.mocked(h.db.execAsync)
      .mockRejectedValueOnce(new Error('db locked'))
      .mockResolvedValue(undefined);

    await expect(store.save(attachment())).rejects.toThrow('db locked');
    await expect(store.save(attachment())).resolves.toBeUndefined();
    expect(h.db.execAsync).toHaveBeenCalledTimes(2);
  });

  it('concurrent first operations share a single table init', async () => {
    const { store } = createFileServiceDeps(fakeDb);
    await Promise.all([
      store.save(attachment()),
      store.save(attachment({ id: 'att-2', hash: 'def456' })),
      store.findByHash('abc123'),
    ]);
    expect(h.db.execAsync).toHaveBeenCalledTimes(1);
  });

  it('findByHash rejects on a corrupt JSON payload', async () => {
    const { store } = createFileServiceDeps(fakeDb);
    vi.mocked(h.db.getFirstAsync).mockResolvedValueOnce({
      payload: 'not-json{',
    });
    await expect(store.findByHash('abc123')).rejects.toThrow(SyntaxError);
  });

  it('findByHash parses the payload row and maps misses to null', async () => {
    const { store } = createFileServiceDeps(fakeDb);
    const att = attachment();
    vi.mocked(h.db.getFirstAsync)
      .mockResolvedValueOnce({ payload: JSON.stringify(att) })
      .mockResolvedValueOnce(null);

    await expect(store.findByHash('abc123')).resolves.toEqual(att);
    expect(h.db.getFirstAsync).toHaveBeenCalledWith(
      'SELECT payload FROM attachments WHERE hash = ?;',
      ['abc123'],
    );
    await expect(store.findByHash('nope')).resolves.toBeNull();
  });
});

describe('file reader sandbox', () => {
  it('reads base64 only from the private attachments tree', async () => {
    const { reader } = fileDeps();
    await expect(
      reader.readAsBase64('file:///docs/attachments/image/a.jpg'),
    ).resolves.toBe('QkFTRTY0');

    await expect(
      reader.readAsBase64('file:///cache/picked.jpg'),
    ).rejects.toThrow('Refusing to read outside private attachments');
    // Traversal inside an attachments-looking prefix is refused too.
    await expect(
      reader.readAsBase64('file:///docs/attachments/../secret.jpg'),
    ).rejects.toThrow('Refusing to read outside private attachments');
    await expect(
      reader.readAsBase64('attachments/image/a.jpg'),
    ).rejects.toThrow('Refusing to read outside private attachments');
  });

  it('refuses encoded/backslash traversals and near-miss prefixes', async () => {
    const { reader } = fileDeps();
    // Encoded traversal: literal checks alone would wave these through.
    for (const uri of [
      'file:///docs/attachments/%2e%2e/%2e%2e/secret.jpg',
      'file:///docs/attachments/%2E%2Esecret.jpg',
      'file:///docs/attachments/..\\..\\secret.jpg',
      'file:///docs/attachments/%5c..%5csecret.jpg',
      'file:///docs/attachments_evil/a.jpg',
      'file:///docs/Attachments/a.jpg',
      'file:///docs/attachments/%E0%A4%A.jpg',
    ]) {
      await expect(reader.readAsBase64(uri), uri).rejects.toThrow(
        'Refusing to read outside private attachments',
      );
    }
  });

  it('propagates underlying read failures', async () => {
    const { reader } = fileDeps();
    h.impls.fileBase64 = () => Promise.reject(new Error('io error'));
    await expect(
      reader.readAsBase64('file:///docs/attachments/image/a.jpg'),
    ).rejects.toThrow('io error');
  });
});

describe('hasher', () => {
  it('SHA-256 digests the file base64', async () => {
    const { hasher } = fileDeps();
    await expect(hasher.hashFile('file:///x.jpg')).resolves.toBe(
      'digest-value',
    );
    expect(h.digestStringAsync).toHaveBeenCalledWith('SHA-256', 'QkFTRTY0');
  });
});

describe('compressor', () => {
  it('returns the source untouched when it already fits (no second pass)', async () => {
    const { compressor } = fileDeps();
    vi.mocked(h.manipulateAsync).mockResolvedValue({
      uri: 'file:///cache/src.jpg',
      width: 800,
      height: 600,
    });
    await expect(
      compressor.compressImage('file:///cache/src.jpg', {
        maxLongEdge: 2048,
        quality: 0.8,
      }),
    ).resolves.toEqual({
      uri: 'file:///cache/src.jpg',
      width: 800,
      height: 600,
    });
    expect(h.manipulateAsync).toHaveBeenCalledTimes(1);
    expect(h.manipulateAsync).toHaveBeenCalledWith(
      'file:///cache/src.jpg',
      [],
      {},
    );
  });

  it('resizes to JPEG at the requested quality when over the long edge', async () => {
    const { compressor } = fileDeps();
    vi.mocked(h.manipulateAsync)
      .mockResolvedValueOnce({
        uri: 'file:///cache/src.jpg',
        width: 4000,
        height: 2000,
      })
      .mockResolvedValueOnce({
        uri: 'file:///cache/out.jpg',
        width: 2048,
        height: 1024,
      });
    await expect(
      compressor.compressImage('file:///cache/src.jpg', {
        maxLongEdge: 2048,
        quality: 0.8,
      }),
    ).resolves.toEqual({
      uri: 'file:///cache/out.jpg',
      width: 2048,
      height: 1024,
    });
    expect(h.manipulateAsync).toHaveBeenCalledTimes(2);
    expect(h.manipulateAsync.mock.calls[1]).toEqual([
      'file:///cache/src.jpg',
      [{ resize: { width: 2048, height: 1024 } }],
      { compress: 0.8, format: 'jpeg' },
    ]);
  });
});

describe('pickers', () => {
  it('pickImages returns [] when permission is denied (never launches)', async () => {
    const { pickers } = fileDeps();
    vi.mocked(h.requestMediaLibraryPermissionsAsync).mockResolvedValue({
      granted: false,
    } as never);
    await expect(pickers.pickImages()).resolves.toEqual([]);
    expect(h.launchImageLibraryAsync).not.toHaveBeenCalled();
  });

  it('pickImages returns [] when the picker is canceled', async () => {
    const { pickers } = fileDeps();
    vi.mocked(h.launchImageLibraryAsync).mockResolvedValue({
      canceled: true,
      assets: [],
    } as never);
    await expect(pickers.pickImages()).resolves.toEqual([]);
  });

  it('pickImages maps assets, omitting absent optional fields', async () => {
    const { pickers } = fileDeps();
    vi.mocked(h.launchImageLibraryAsync).mockResolvedValue({
      canceled: false,
      assets: [
        {
          uri: 'file:///a.jpg',
          fileName: 'a.jpg',
          mimeType: 'image/jpeg',
          fileSize: 123,
          width: 10,
          height: 20,
        },
        { uri: 'file:///b.jpg', width: 5, height: 6 },
      ],
    } as never);
    await expect(pickers.pickImages()).resolves.toEqual([
      {
        uri: 'file:///a.jpg',
        name: 'a.jpg',
        mimeType: 'image/jpeg',
        size: 123,
        width: 10,
        height: 20,
      },
      { uri: 'file:///b.jpg', width: 5, height: 6 },
    ]);
    expect(h.launchImageLibraryAsync).toHaveBeenCalledWith({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      quality: 1,
    });
  });

  it('pickDocument returns [] on cancel and maps assets otherwise', async () => {
    const { pickers } = fileDeps();
    await expect(pickers.pickDocument()).resolves.toEqual([]);

    vi.mocked(h.getDocumentAsync).mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///doc.pdf', name: 'doc.pdf', mimeType: 'application/pdf', size: 9 },
        { uri: 'file:///bare', name: 'bare' },
      ],
    } as never);
    await expect(pickers.pickDocument()).resolves.toEqual([
      {
        uri: 'file:///doc.pdf',
        name: 'doc.pdf',
        mimeType: 'application/pdf',
        size: 9,
      },
      { uri: 'file:///bare', name: 'bare' },
    ]);
    expect(h.getDocumentAsync).toHaveBeenCalledWith({
      multiple: true,
      copyToCacheDirectory: true,
    });
  });
});

describe('storer', () => {
  it('copies into attachments/<kind>/ under a sanitized timestamped name', async () => {
    const { storer } = fileDeps();
    const result = await storer.storeFile(
      'file:///cache/my photo (1).jpg?token=1#frag',
      'image',
    );

    expect(h.directoryCreates).toEqual([
      {
        uri: 'file:///docs/attachments/image',
        options: { intermediates: true, idempotent: true },
      },
    ]);
    expect(h.fileCopies).toHaveLength(1);
    expect(h.fileCopies[0].from).toBe(
      'file:///cache/my photo (1).jpg?token=1#frag',
    );
    expect(h.fileCopies[0].toUri).toMatch(
      /^file:\/\/\/docs\/attachments\/image\/[0-9a-z]+-my_photo__1_\.jpg$/,
    );
    expect(h.fileCopies[0].options).toEqual({ overwrite: true });
    expect(result).toEqual({
      localPath: h.fileCopies[0].toUri,
      uri: h.fileCopies[0].toUri,
    });
  });

  it('falls back to "file" for nameless URIs and decodes %XX before sanitizing', async () => {
    const { storer } = fileDeps();
    const nameless = await storer.storeFile('file:///cache/', 'file');
    expect(nameless.uri).toMatch(/attachments\/file\/[0-9a-z]+-file$/);

    const encoded = await storer.storeFile(
      'file:///cache/%E7%85%A7%E7%89%87.jpg',
      'image',
    );
    // 照片 decodes to CJK, which is outside [\w.\-] and becomes ___.
    expect(encoded.uri).toMatch(/attachments\/image\/[0-9a-z]+-__\.jpg$/);
  });
});
