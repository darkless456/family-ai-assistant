import { describe, expect, it, vi } from 'vitest';

import { AIService } from './ai/ai-service';
import { FileService, InMemoryAttachmentStore } from './files/file-service';
import type { FileServiceDeps } from './files/file-service';
import { NotifyService } from './notify/notify-service';
import { JobScheduler } from './notify/scheduler';
import {
  InMemoryKeyValueStore,
  InMemorySecureStore,
} from './storage/in-memory';
import { HostRepository } from './storage/host-repository';
import type { SqlDatabaseAdapter } from './storage/types';
import { MissingFileStoreError, createCoreServices } from './create-core-services';

const stubDb = {
  execAsync: vi.fn(async () => undefined),
  runAsync: vi.fn(async () => ({ changes: 1, lastInsertRowId: 1 })),
  getFirstAsync: vi.fn(async () => null),
  getAllAsync: vi.fn(async () => []),
} as unknown as SqlDatabaseAdapter;

function fileDeps(overrides: Partial<FileServiceDeps> = {}): FileServiceDeps {
  return {
    hasher: { hashFile: async (uri) => `hash:${uri}` },
    storer: {
      storeFile: async (uri) => ({ localPath: `/stored/${uri}`, uri }),
    },
    store: new InMemoryAttachmentStore(),
    ...overrides,
  };
}

function makeServices(fileService: FileServiceDeps = fileDeps()) {
  const keyValue = new InMemoryKeyValueStore();
  return {
    keyValue,
    services: createCoreServices({
      db: stubDb,
      keyValue,
      secureStore: new InMemorySecureStore(),
      fileService,
    }),
  };
}

describe('createCoreServices', () => {
  it('assembles host repository, services, scheduler and storage factory', () => {
    const { services } = makeServices();
    expect(services.hostRepository).toBeInstanceOf(HostRepository);
    expect(services.ai).toBeInstanceOf(AIService);
    expect(services.files).toBeInstanceOf(FileService);
    expect(services.notify).toBeInstanceOf(NotifyService);
    expect(services.scheduler).toBeInstanceOf(JobScheduler);
    expect(typeof services.namespacedStorage).toBe('function');
  });

  it('namespacedStorage returns isolated per-plugin views over the shared KV', async () => {
    const { services } = makeServices();
    const alpha = services.namespacedStorage('alpha');
    const beta = services.namespacedStorage('beta');

    await alpha.set('key', 'alpha-value');
    await expect(beta.get('key')).resolves.toBeNull();
    await expect(alpha.get('key')).resolves.toBe('alpha-value');
    await expect(beta.keys()).resolves.toEqual([]);
  });

  it.each([
    ['hasher', { hasher: undefined }],
    ['storer', { storer: undefined }],
    ['store', { store: undefined }],
  ])('requires the file service %s adapter', (_name, missing) => {
    expect(() =>
      createCoreServices({
        db: stubDb,
        keyValue: new InMemoryKeyValueStore(),
        secureStore: new InMemorySecureStore(),
        fileService: fileDeps(missing as Partial<FileServiceDeps>),
      }),
    ).toThrow(MissingFileStoreError);
  });

  it('wires the supplied file service dependencies through', async () => {
    const storeFile = vi.fn(async (uri: string) => ({
      localPath: `/stored/${uri}`,
      uri,
    }));
    const { services } = makeServices(
      fileDeps({
        storer: { storeFile },
        pickers: {
          pickImages: async () => [{ uri: 'file:///picked.png' }],
          pickDocument: async () => [],
        },
      }),
    );

    await expect(services.files.pickImages()).resolves.toEqual([
      { uri: 'file:///picked.png' },
    ]);
    const attachment = await services.files.prepareAttachment({
      uri: 'file:///doc.pdf',
      name: 'doc.pdf',
    });
    expect(storeFile).toHaveBeenCalledTimes(1);
    expect(attachment.hash).toBe('hash:file:///doc.pdf');
  });

  it('creates a notify service that reports a missing adapter instead of crashing', async () => {
    const { services } = makeServices();
    await expect(
      services.notify.schedule({ title: '提醒' }),
    ).rejects.toThrow(/not configured/);
  });
});
