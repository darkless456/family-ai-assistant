import { generateId } from '../storage/types';
import {
  IMAGE_JPEG_QUALITY,
  IMAGE_MAX_LONG_EDGE,
  computeTargetSize,
  validateSelectedFile,
} from './preprocess';
import {
  AttachmentStore,
  FileHasherAdapter,
  FilePickerAdapter,
  FileReaderAdapter,
  FileServiceContract,
  FileServiceError,
  FileStorerAdapter,
  ImageCompressorAdapter,
  SelectedFile,
  StoredAttachment,
} from './types';

export interface FileServiceDeps {
  pickers?: FilePickerAdapter;
  compressor?: ImageCompressorAdapter;
  hasher: FileHasherAdapter;
  storer: FileStorerAdapter;
  store: AttachmentStore;
  /** Optional: without it, `readAsDataUrl` rejects (see pickers). */
  reader?: FileReaderAdapter;
  maxFileSizeBytes?: number;
  now?: () => number;
}

/** In-memory attachment metadata store (dev/tests; SQL-backed in prod). */
export class InMemoryAttachmentStore implements AttachmentStore {
  private readonly byId = new Map<string, StoredAttachment>();
  private readonly byHash = new Map<string, StoredAttachment>();

  save(attachment: StoredAttachment): Promise<void> {
    this.byId.set(attachment.id, attachment);
    this.byHash.set(attachment.hash, attachment);
    return Promise.resolve();
  }

  findByHash(hash: string): Promise<StoredAttachment | null> {
    return Promise.resolve(this.byHash.get(hash) ?? null);
  }

  list(): StoredAttachment[] {
    return [...this.byId.values()];
  }
}

/**
 * Validates, optionally compresses images, hashes for de-duplication,
 * stores the original under app-private storage, and persists metadata.
 */
export class FileService implements FileServiceContract {
  private readonly now: () => number;

  constructor(private readonly deps: FileServiceDeps) {
    this.now = deps.now ?? Date.now;
  }

  pickImages(): Promise<SelectedFile[]> {
    return this.requirePickers().pickImages();
  }

  pickDocument(): Promise<SelectedFile[]> {
    return this.requirePickers().pickDocument();
  }

  async prepareAttachment(file: SelectedFile): Promise<StoredAttachment> {
    const { kind, mime } = validateSelectedFile(file, {
      maxSizeBytes: this.deps.maxFileSizeBytes,
    });

    let prepared = file;
    if (
      kind === 'image' &&
      this.deps.compressor &&
      file.width !== undefined &&
      file.height !== undefined &&
      computeTargetSize(file.width, file.height, IMAGE_MAX_LONG_EDGE)
        .needsResize
    ) {
      const compressed = await this.deps.compressor.compressImage(file.uri, {
        maxLongEdge: IMAGE_MAX_LONG_EDGE,
        quality: IMAGE_JPEG_QUALITY,
      });
      prepared = {
        ...file,
        uri: compressed.uri,
        width: compressed.width,
        height: compressed.height,
        ...(compressed.size !== undefined ? { size: compressed.size } : {}),
      };
    }

    const hash = await this.deps.hasher.hashFile(prepared.uri);
    const existing = await this.deps.store.findByHash(hash);
    if (existing) {
      return existing;
    }

    const stored = await this.deps.storer.storeFile(prepared.uri, kind);
    const attachment: StoredAttachment = {
      id: generateId('att'),
      kind,
      mime,
      size: prepared.size ?? 0,
      localPath: stored.localPath,
      uri: stored.uri,
      ...(prepared.name ? { name: prepared.name } : {}),
      hash,
      ...(prepared.width !== undefined ? { width: prepared.width } : {}),
      ...(prepared.height !== undefined ? { height: prepared.height } : {}),
      createdAt: this.now(),
    };
    await this.deps.store.save(attachment);
    return attachment;
  }

  async readAsDataUrl(attachment: StoredAttachment): Promise<string> {
    const reader = this.deps.reader;
    if (!reader) {
      throw new FileServiceError('File reader adapter is not configured');
    }
    const uri = attachment.localPath || attachment.uri;
    if (!uri) {
      throw new FileServiceError('Attachment has no readable file');
    }
    const base64 = await reader.readAsBase64(uri);
    return `data:${attachment.mime};base64,${base64}`;
  }

  private requirePickers(): FilePickerAdapter {
    if (!this.deps.pickers) {
      throw new FileServiceError('File picker adapter is not configured');
    }
    return this.deps.pickers;
  }
}
