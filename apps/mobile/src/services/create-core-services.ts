import { AIService } from './ai/ai-service';
import { FileService, FileServiceDeps } from './files/file-service';
import { NotifyService } from './notify/notify-service';
import { NotifyAdapter } from './notify/types';
import { JobScheduler } from './notify/scheduler';
import { HostRepository } from './storage/host-repository';
import { NamespacedStorageImpl } from './storage/namespaced';
import type { NamespacedStorage } from '@family-ai/plugin-sdk';

import {
  KeyValueStoreAdapter,
  SecureStoreAdapter,
  SqlDatabaseAdapter,
} from './storage/types';

export interface CoreServices {
  hostRepository: HostRepository;
  ai: AIService;
  files: FileService;
  notify: NotifyService;
  scheduler: JobScheduler;
  namespacedStorage(pluginId: string): NamespacedStorage;
}

export interface CreateCoreServicesOptions {
  db: SqlDatabaseAdapter;
  keyValue: KeyValueStoreAdapter;
  secureStore: SecureStoreAdapter;
  /** Platform file adapters, wired at bootstrap (hasher/storer/store required). */
  fileService: FileServiceDeps;
  notifyAdapter?: NotifyAdapter;
  aiFetch?: typeof fetch;
}

export class MissingFileStoreError extends Error {
  constructor() {
    super('File hasher, storer and attachment store are required to create FileService');
    this.name = 'MissingFileStoreError';
  }
}

/**
 * Assembles the host core services from injected platform adapters.
 * Call `hostRepository.init()` (createHostCore does) before use.
 */
export function createCoreServices(
  options: CreateCoreServicesOptions,
): CoreServices {
  const hostRepository = new HostRepository(options.db);
  const ai = new AIService({
    profiles: hostRepository,
    modelCache: hostRepository,
    secureStore: options.secureStore,
    ...(options.aiFetch ? { fetchFn: options.aiFetch } : {}),
  });

  if (
    !options.fileService.hasher ||
    !options.fileService.storer ||
    !options.fileService.store
  ) {
    throw new MissingFileStoreError();
  }
  const files = new FileService(options.fileService);

  const notify = new NotifyService(options.notifyAdapter ?? null);
  const scheduler = new JobScheduler();

  return {
    hostRepository,
    ai,
    files,
    notify,
    scheduler,
    namespacedStorage: (pluginId: string) =>
      new NamespacedStorageImpl(options.keyValue, pluginId),
  };
}
