import type {
  AIServiceContract,
  FileServiceContract,
  NamespacedStorage,
  NotifyContract,
} from '@family-ai/plugin-sdk';
import type { NotifyService } from '../services';

import { NamespacedEvents } from './event-bus';
import type { IntentRouter } from './intent-router';
import type { PermissionGateway } from './permissions';
import type {
  FamilyPlugin,
  Permission,
  PluginContext,
  PluginManifest,
  SharedUIComponents,
} from '@family-ai/plugin-sdk';
import type { EventBus } from './event-bus';

export interface PluginContextServices {
  ai: AIServiceContract;
  files: FileServiceContract;
  /** Host service with owner-bound scheduling; plugins see NotifyContract. */
  notify: Pick<NotifyService, 'scheduleFor' | 'cancelFor' | 'requestPermission'>;
}

export interface CreatePluginContextOptions {
  manifest: PluginManifest;
  services: PluginContextServices;
  gateway: PermissionGateway;
  eventBus: EventBus;
  intentRouter: IntentRouter;
  storage: NamespacedStorage;
  ui?: SharedUIComponents;
}

export type CreatedPluginContext = PluginContext & {
  disposeContext(): void;
};

/**
 * Builds the permission-gated, namespaced PluginContext handed to a
 * plugin. Every capability call first asserts the plugin's grant, so a
 * plugin can never reach a service (or an API key) it was not given.
 */
export function createPluginContext(
  options: CreatePluginContextOptions,
): CreatedPluginContext {
  const { manifest, services, gateway, eventBus, intentRouter } = options;
  const pluginId = manifest.id;
  const events = new NamespacedEvents(eventBus, pluginId);

  const assert = (permission: Permission): void => {
    gateway.assert(pluginId, permission);
  };

  const ai: AIServiceContract = {
    listModels: (profileId) => {
      assert('ai.use');
      return services.ai.listModels(profileId);
    },
    refreshModels: (profileId, options) => {
      assert('ai.use');
      return services.ai.refreshModels(profileId, options);
    },
    streamChat: (input, callbacks) => {
      assert('ai.use');
      return services.ai.streamChat(input, callbacks);
    },
    testConnection: (profileId) => {
      assert('ai.use');
      return services.ai.testConnection(profileId);
    },
    getProfiles: () => {
      assert('ai.use');
      return services.ai.getProfiles();
    },
  };

  const files: FileServiceContract = {
    pickImages: () => {
      assert('files.read');
      return services.files.pickImages();
    },
    pickDocument: () => {
      assert('files.read');
      return services.files.pickDocument();
    },
    prepareAttachment: (file) => {
      assert('files.write');
      return services.files.prepareAttachment(file);
    },
    readAsDataUrl: (attachment) => {
      assert('files.read');
      return services.files.readAsDataUrl(attachment);
    },
  };

  const notify: NotifyContract = {
    schedule: (input) => {
      assert('notify.schedule');
      return services.notify.scheduleFor(pluginId, input);
    },
    cancel: (id) => {
      assert('notify.schedule');
      return services.notify.cancelFor(pluginId, id);
    },
    requestPermission: () => {
      assert('notify.schedule');
      return services.notify.requestPermission();
    },
  };

  return {
    pluginId,
    manifest,
    ai,
    files,
    notify,
    storage: options.storage,
    events,
    intents: {
      emit: ((name: string, payload?: unknown) =>
        intentRouter.emit(name, payload, pluginId)) as PluginContext['intents']['emit'],
      on: ((name: string, handler: (payload: unknown, source: string) => void) => {
        const router = intentRouter as unknown as {
          register(
            intentName: string,
            owner: string,
            h: (payload: unknown, sourcePluginId: string) => void,
          ): void;
        };
        router.register(name, pluginId, handler);
        return () => intentRouter.unregister(name, pluginId);
      }) as PluginContext['intents']['on'],
    },
    ui: options.ui ?? {},
    hasPermission: (permission) => gateway.has(pluginId, permission),
    disposeContext: () => {
      events.dispose();
      intentRouter.unregisterByOwner(pluginId);
    },
  };
}

export function assertManifestAuthorized(
  manifest: PluginManifest | FamilyPlugin['manifest'],
  gateway: PermissionGateway,
): void {
  gateway.assertManifestAuthorized(manifest);
}
