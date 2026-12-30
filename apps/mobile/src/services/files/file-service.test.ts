import { describe, expect, it, vi } from 'vitest';

import {
  FileService,
  InMemoryAttachmentStore,
} from './file-service';
import type { FileServiceDeps } from './file-service';
import { FileServiceError, FileValidationError } from './types';
import type {
  FileHasherAdapter,
  FilePickerAdapter,
  FileStorerAdapter,
  ImageCompressorAdapter,
  SelectedFile,
} from './types';

interface Harness {
  service: FileService;
  store: InMemoryAttachmentStore;
  hasher: FileHasherAdapter;
  storer: FileStorerAdapter;
  compressor: ImageCompressorAdapter;
  pickers: FilePickerAdapter;
  hashOf: Map<string, string>;
}

function makeService(
  extra: Partial<FileServiceDeps> = {},
  opts: { withCompressor?: boolean; withPickers?: boolean } = {},
): Harness {
  const hashOf = new Map<string, string>([
    ['file:///photo.jpg', 'hash-photo'],
    ['file:///compressed.jpg', 'hash-compressed'],
    ['file:///doc.pdf', 'hash-doc'],
  ]);
  const store = new InMemoryAttachmentStore();
  const hasher: FileHasherAdapter = {
    hashFile: vi.fn(async (uri: string) => {
      const hash = hashOf.get(uri);
      if (!hash) {
        throw new Error(`unknown uri ${uri}`);
      }
      return hash;
    }),
  };
  const storer: FileStorerAdapter = {
    storeFile: vi.fn(async (uri: string, kind: string) => ({
      localPath: `/private/${kind}/${uri.split('/').pop() ?? 'file'}`,
      uri: `stored://${uri.split('/').pop() ?? 'file'}`,
    })),
  };
  const compressor: ImageCompressorAdapter = {
    compressImage: vi.fn(async (_uri: string, options) => ({
      uri: 'file:///compressed.jpg',
      width: options.maxLongEdge,
      height: Math.round(options.maxLongEdge / 2),
      size: 1234,
    })),
  };
  const pickers: FilePickerAdapter = {
    pickImages: vi.fn(async () => [{ uri: 'file:///photo.jpg' }]),
    pickDocument: vi.fn(async () => [{ uri: 'file:///doc.pdf' }]),
  };
  const service = new FileService({
    hasher,
    storer,
    store,
    now: () => 1700000000000,
    ...(opts.withPickers === false ? {} : { pickers }),
    ...(opts.withCompressor ? { compressor } : {}),
    ...extra,
  });
  return { service, store, hasher, storer, compressor, pickers, hashOf };
}

const PHOTO: SelectedFile = {
  uri: 'file:///photo.jpg',
  name: 'photo.jpg',
  size: 5000,
  width: 800,
  height: 600,
};

describe('InMemoryAttachmentStore', () => {
  it('finds attachments by hash and lists them', async () => {
    const store = new InMemoryAttachmentStore();
    const attachment = {
      id: 'att_1',
      kind: 'image' as const,
      mime: 'image/jpeg',
      size: 1,
      localPath: '/x',
      hash: 'h1',
      createdAt: 1,
    };
    await expect(store.findByHash('h1')).resolves.toBeNull();
    await store.save(attachment);
    await expect(store.findByHash('h1')).resolves.toBe(attachment);
    expect(store.list()).toEqual([attachment]);
  });
});

describe('FileService pickers', () => {
  it('delegates to the picker adapter', async () => {
    const { service, pickers } = makeService();
    await expect(service.pickImages()).resolves.toEqual([
      { uri: 'file:///photo.jpg' },
    ]);
    await expect(service.pickDocument()).resolves.toEqual([
      { uri: 'file:///doc.pdf' },
    ]);
    expect(pickers.pickImages).toHaveBeenCalledTimes(1);
  });

  it('fails clearly when no picker adapter is configured', async () => {
    const { service } = makeService({}, { withPickers: false });
    expect(() => service.pickImages()).toThrow(FileServiceError);
    expect(() => service.pickImages()).toThrow(/picker/);
    expect(() => service.pickDocument()).toThrow(FileServiceError);
  });
});

describe('FileService.prepareAttachment', () => {
  it('validates, hashes, stores and persists metadata', async () => {
    const { service, store, storer } = makeService();
    const attachment = await service.prepareAttachment(PHOTO);

    expect(attachment.kind).toBe('image');
    expect(attachment.mime).toBe('image/jpeg');
    expect(attachment.hash).toBe('hash-photo');
    expect(attachment.size).toBe(5000);
    expect(attachment.name).toBe('photo.jpg');
    expect(attachment.width).toBe(800);
    expect(attachment.height).toBe(600);
    expect(attachment.localPath).toBe('/private/image/photo.jpg');
    expect(attachment.createdAt).toBe(1700000000000);
    expect(attachment.id).toMatch(/^att_/);
    expect(storer.storeFile).toHaveBeenCalledWith('file:///photo.jpg', 'image');
    await expect(store.findByHash('hash-photo')).resolves.toBe(attachment);
  });

  it('rejects invalid files before hashing or storing', async () => {
    const { service, hasher, storer } = makeService();
    await expect(
      service.prepareAttachment({ uri: 'file:///x.exe', name: 'x.exe' }),
    ).rejects.toBeInstanceOf(FileValidationError);
    await expect(
      service.prepareAttachment({ uri: 'file:///photo.jpg', size: 10 ** 9 }),
    ).rejects.toThrow(/too large/);
    expect(hasher.hashFile).not.toHaveBeenCalled();
    expect(storer.storeFile).not.toHaveBeenCalled();
  });

  it('deduplicates by content hash without storing twice', async () => {
    const { service, store, storer } = makeService();
    const first = await service.prepareAttachment(PHOTO);
    const second = await service.prepareAttachment({ ...PHOTO, name: 'copy.jpg' });

    expect(second.id).toBe(first.id);
    expect(storer.storeFile).toHaveBeenCalledTimes(1);
    expect(store.list()).toHaveLength(1);
  });

  it('defaults size to 0 and omits absent optional fields', async () => {
    const { service } = makeService();
    const attachment = await service.prepareAttachment({ uri: 'file:///doc.pdf' });
    expect(attachment).toMatchObject({
      kind: 'file',
      mime: 'application/pdf',
      hash: 'hash-doc',
      size: 0,
      createdAt: 1700000000000,
    });
    expect(attachment.name).toBeUndefined();
    expect(attachment.width).toBeUndefined();
    expect(attachment.height).toBeUndefined();
  });

  it('compresses oversized images before hashing and storing', async () => {
    const { service, compressor, storer } = makeService(
      {},
      { withCompressor: true },
    );
    const attachment = await service.prepareAttachment({
      ...PHOTO,
      width: 4096,
      height: 2048,
    });

    expect(compressor.compressImage).toHaveBeenCalledWith('file:///photo.jpg', {
      maxLongEdge: 2048,
      quality: 0.8,
    });
    expect(attachment.hash).toBe('hash-compressed');
    expect(attachment.width).toBe(2048);
    expect(attachment.height).toBe(1024);
    expect(attachment.size).toBe(1234);
    expect(storer.storeFile).toHaveBeenCalledWith(
      'file:///compressed.jpg',
      'image',
    );
  });

  it('does not compress small images, non-images, or absent compressor', async () => {
    const { service, compressor } = makeService({}, { withCompressor: true });
    await service.prepareAttachment(PHOTO); // 800x600 fits
    await service.prepareAttachment({
      uri: 'file:///doc.pdf',
      width: 9999,
      height: 9999,
    });
    expect(compressor.compressImage).not.toHaveBeenCalled();

    const plain = makeService();
    const attachment = await plain.service.prepareAttachment({
      ...PHOTO,
      width: 4096,
      height: 2048,
    });
    expect(attachment.hash).toBe('hash-photo');
    expect(attachment.width).toBe(4096);
  });

  it('honours a custom max file size', async () => {
    const { service } = makeService({ maxFileSizeBytes: 100 });
    await expect(
      service.prepareAttachment({ uri: 'file:///photo.jpg', size: 101 }),
    ).rejects.toThrow(/too large/);
  });
});

describe('FileService.readAsDataUrl', () => {
  function makeReaderService(readerImpl?: (uri: string) => Promise<string>) {
    const reader = {
      readAsBase64: vi.fn(
        readerImpl ?? (async () => 'AAA'),
      ),
    };
    const { service } = makeService({ reader });
    return { service, reader };
  }

  const attachment = {
    id: 'att_1',
    kind: 'image' as const,
    mime: 'image/png',
    size: 3,
    localPath: '/private/image/a.png',
    uri: 'stored://a.png',
    hash: 'h1',
    createdAt: 1,
  };

  it('prefers localPath and wraps the base64 as a data URL', async () => {
    const { service, reader } = makeReaderService();
    await expect(service.readAsDataUrl(attachment)).resolves.toBe(
      'data:image/png;base64,AAA',
    );
    expect(reader.readAsBase64).toHaveBeenCalledWith('/private/image/a.png');
  });

  it('falls back to uri when localPath is undefined or empty', async () => {
    const { service, reader } = makeReaderService();
    await service.readAsDataUrl({ ...attachment, localPath: undefined as never });
    expect(reader.readAsBase64).toHaveBeenLastCalledWith('stored://a.png');

    await service.readAsDataUrl({ ...attachment, localPath: '' });
    expect(reader.readAsBase64).toHaveBeenLastCalledWith('stored://a.png');
  });

  it('rejects when no reader is configured or no path is readable', async () => {
    const { service } = makeService();
    await expect(service.readAsDataUrl(attachment)).rejects.toThrow(
      FileServiceError,
    );
    await expect(service.readAsDataUrl(attachment)).rejects.toThrow(/reader/);

    const { service: withReader } = makeReaderService();
    const pathless = {
      ...attachment,
      localPath: undefined,
      uri: undefined,
    } as never;
    await expect(withReader.readAsDataUrl(pathless)).rejects.toThrow(
      FileServiceError,
    );
    await expect(withReader.readAsDataUrl(pathless)).rejects.toThrow(
      /no readable/,
    );
  });

  it('propagates reader failures unwrapped', async () => {
    const boom = new Error('io down');
    const { service } = makeReaderService(async () => {
      throw boom;
    });
    await expect(service.readAsDataUrl(attachment)).rejects.toBe(boom);
  });
});
