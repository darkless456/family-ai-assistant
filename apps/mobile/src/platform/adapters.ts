/**
 * Platform adapters binding the host's injected service interfaces to real
 * Expo / native implementations. This is host bootstrap territory: plugins
 * never see these, they only receive the resulting PluginContext services.
 */
import * as Crypto from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as SecureStore from 'expo-secure-store';
import * as SQLite from 'expo-sqlite';
import { createMMKV } from 'react-native-mmkv';

import type { FileServiceDeps } from '../services/files/file-service';
import { computeTargetSize } from '../services/files/preprocess';
import type {
  AttachmentStore,
  FilePickerAdapter,
  FileReaderAdapter,
  ImageCompressorAdapter,
  FileHasherAdapter,
  FileStorerAdapter,
  KeyValueStoreAdapter,
  SecureStoreAdapter,
  SqlDatabaseAdapter,
  SqlParams,
  StoredAttachment,
} from '../services';

function bindParams(
  params: SqlParams | undefined,
): { args: unknown[] } {
  if (params === undefined) return { args: [] };
  if (Array.isArray(params)) return { args: [...params] };
  return { args: [params] };
}

// ---------------------------------------------------------------------------
// SQLite (host tables + attachment metadata)
// ---------------------------------------------------------------------------

export async function createSqlAdapter(): Promise<SqlDatabaseAdapter> {
  const db = await SQLite.openDatabaseAsync('family-ai-assistant.db');
  return {
    execAsync: (source) => db.execAsync(source),
    runAsync: async (source, params) => {
      const { args } = bindParams(params);
      return db.runAsync(source, args as never);
    },
    getFirstAsync: async <T>(source: string, params?: SqlParams) => {
      const { args } = bindParams(params);
      return db.getFirstAsync<T>(source, args as never);
    },
    getAllAsync: async <T>(source: string, params?: SqlParams) => {
      const { args } = bindParams(params);
      return db.getAllAsync<T>(source, args as never);
    },
  };
}

/** SQLite-backed attachment metadata store (dedupe by content hash). */
class SqlAttachmentStore implements AttachmentStore {
  private initPromise: Promise<void> | null = null;

  constructor(private readonly db: SqlDatabaseAdapter) {}

  private init(): Promise<void> {
    // A failed init must not memoize the rejection forever: clear the
    // cached promise so the next save/find retries table creation.
    this.initPromise ??= this.db
      .execAsync(
        `CREATE TABLE IF NOT EXISTS attachments (
           id TEXT PRIMARY KEY,
           hash TEXT NOT NULL UNIQUE,
           payload TEXT NOT NULL
         );`,
      )
      .catch((error: unknown) => {
        this.initPromise = null;
        throw error;
      });
    return this.initPromise;
  }

  async save(attachment: StoredAttachment): Promise<void> {
    await this.init();
    await this.db.runAsync(
      `INSERT INTO attachments (id, hash, payload) VALUES (?, ?, ?)
       ON CONFLICT(hash) DO UPDATE SET payload = excluded.payload;`,
      [attachment.id, attachment.hash, JSON.stringify(attachment)],
    );
  }

  async findByHash(hash: string): Promise<StoredAttachment | null> {
    await this.init();
    const row = await this.db.getFirstAsync<{ payload: string }>(
      'SELECT payload FROM attachments WHERE hash = ?;',
      [hash],
    );
    return row ? (JSON.parse(row.payload) as StoredAttachment) : null;
  }
}

// ---------------------------------------------------------------------------
// MMKV (non-sensitive config) + SecureStore (API keys only)
// ---------------------------------------------------------------------------

export function createKeyValueAdapter(): KeyValueStoreAdapter {
  const mmkv = createMMKV({ id: 'family-ai-assistant' });
  return {
    getAsync: async (key) => mmkv.getString(key) ?? null,
    setAsync: async (key, value) => {
      mmkv.set(key, value);
    },
    deleteAsync: async (key) => {
      mmkv.remove(key);
    },
    getAllKeysAsync: async () => mmkv.getAllKeys(),
  };
}

export const secureStoreAdapter: SecureStoreAdapter = {
  getItemAsync: (key) => SecureStore.getItemAsync(key),
  setItemAsync: (key, value) => SecureStore.setItemAsync(key, value),
  deleteItemAsync: (key) => SecureStore.deleteItemAsync(key),
};

// ---------------------------------------------------------------------------
// File service pieces (pickers / compression / hashing / private storage)
// ---------------------------------------------------------------------------

const pickers: FilePickerAdapter = {
  async pickImages() {
    const permission =
      await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      return [];
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      quality: 1,
    });
    if (result.canceled) {
      return [];
    }
    return result.assets.map((asset) => ({
      uri: asset.uri,
      ...(asset.fileName ? { name: asset.fileName } : {}),
      ...(asset.mimeType ? { mimeType: asset.mimeType } : {}),
      ...(asset.fileSize !== undefined ? { size: asset.fileSize } : {}),
      width: asset.width,
      height: asset.height,
    }));
  },

  async pickDocument() {
    const result = await DocumentPicker.getDocumentAsync({
      multiple: true,
      copyToCacheDirectory: true,
    });
    if (result.canceled) {
      return [];
    }
    return result.assets.map((asset) => ({
      uri: asset.uri,
      name: asset.name,
      ...(asset.mimeType ? { mimeType: asset.mimeType } : {}),
      ...(asset.size !== undefined ? { size: asset.size } : {}),
    }));
  },
};

const compressor: ImageCompressorAdapter = {
  async compressImage(uri, options) {
    // A no-op manipulation reveals the source dimensions, which the host
    // FileService interface intentionally does not pass through.
    const source = await ImageManipulator.manipulateAsync(uri, [], {});
    const target = computeTargetSize(
      source.width,
      source.height,
      options.maxLongEdge,
    );
    if (!target.needsResize) {
      return { uri: source.uri, width: source.width, height: source.height };
    }
    const resized = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: target.width, height: target.height } }],
      {
        compress: options.quality,
        format: ImageManipulator.SaveFormat.JPEG,
      },
    );
    return { uri: resized.uri, width: resized.width, height: resized.height };
  },
};

const hasher: FileHasherAdapter = {
  async hashFile(uri) {
    const base64 = await new File(uri).base64();
    return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, base64);
  },
};

const reader: FileReaderAdapter = {
  async readAsBase64(uri) {
    // Sandbox: plugins hand back StoredAttachment records, but the host
    // only ever serves files it copied into its private attachments/
    // tree (see `storer` below) — never picker cache files or paths a
    // plugin fabricated. Stored files always live under attachments/<kind>/.
    // Decode first so encoded traversals (`%2e%2e`, `%5c`) cannot slip
    // past the literal checks; malformed escapes are refused outright.
    let decoded: string;
    try {
      decoded = decodeURIComponent(uri);
    } catch {
      throw new Error(`Refusing to read outside private attachments: ${uri}`);
    }
    if (
      !decoded.includes('/attachments/') ||
      decoded.includes('..') ||
      decoded.includes('\\')
    ) {
      throw new Error(`Refusing to read outside private attachments: ${uri}`);
    }
    return new File(uri).base64();
  },
};

function basenameOf(uri: string): string {
  const clean = uri.split('?')[0].split('#')[0];
  const lastSlash = clean.lastIndexOf('/');
  const name = lastSlash >= 0 ? clean.slice(lastSlash + 1) : clean;
  return decodeURIComponent(name).replace(/[^\w.\-]/g, '_') || 'file';
}

const storer: FileStorerAdapter = {
  async storeFile(uri, kind) {
    const directory = new Directory(Paths.document, 'attachments', kind);
    directory.create({ intermediates: true, idempotent: true });
    const destination = new File(
      directory,
      `${Date.now().toString(36)}-${basenameOf(uri)}`,
    );
    await new File(uri).copy(destination, { overwrite: true });
    return { localPath: destination.uri, uri: destination.uri };
  },
};

export function createFileServiceDeps(db: SqlDatabaseAdapter): FileServiceDeps {
  return {
    pickers,
    compressor,
    hasher,
    storer,
    reader,
    store: new SqlAttachmentStore(db),
  };
}
