import {
  CoreServices,
  CreateCoreServicesOptions,
  createCoreServices,
} from '@family-ai/core-services';
import { EventBus } from './event-bus';
import { IntentRouter } from './intent-router';
import { PermissionGateway } from './permissions';
import {
  CreatedPluginContext,
  createPluginContext,
} from './plugin-context';
import type {
  FamilyPlugin,
  Permission,
  PluginManifest,
  SharedUIComponents,
} from '@family-ai/plugin-sdk';
import { PluginRegistry } from './registry';

export interface HostCore {
  services: CoreServices;
  registry: PluginRegistry;
  gateway: PermissionGateway;
  eventBus: EventBus;
  intentRouter: IntentRouter;
  registerPlugin(plugin: FamilyPlugin): void;
  grantPermissions(pluginId: string, permissions: Permission[]): Promise<void>;
  revokePermissions(pluginId: string, permissions: Permission[]): Promise<void>;
  enablePlugin(pluginId: string): Promise<void>;
  disablePlugin(pluginId: string): Promise<void>;
  createContext(manifest: PluginManifest): CreatedPluginContext;
}

export interface CreateHostCoreOptions extends CreateCoreServicesOptions {
  hostSdkVersion?: string;
  sharedUI?: SharedUIComponents;
  onEventHandlerError?: (error: unknown, event: string) => void;
}

/**
 * Host bootstrap: core services + plugin contract machinery wired
 * together. Plugin enablement checks manifest permissions first, then
 * runs init(ctx); disablement runs dispose(ctx) and tears down the
 * plugin's event/intent subscriptions.
 */
export async function createHostCore(
  options: CreateHostCoreOptions,
): Promise<HostCore> {
  const { hostSdkVersion, sharedUI, onEventHandlerError, ...serviceOptions } =
    options;
  const services = createCoreServices(serviceOptions);
  await services.hostRepository.init();

  const gateway = new PermissionGateway({ store: services.hostRepository });
  await gateway.load();

  const eventBus = new EventBus(
    onEventHandlerError
      ? { onHandlerError: onEventHandlerError }
      : undefined,
  );
  const intentRouter = new IntentRouter({
    permissions: (pluginId, permission) => gateway.has(pluginId, permission),
  });
  const registry = new PluginRegistry(
    hostSdkVersion ? { hostSdkVersion } : undefined,
  );

  const createContext = (
    manifest: PluginManifest,
  ): CreatedPluginContext =>
    createPluginContext({
      manifest,
      services: {
        ai: services.ai,
        files: services.files,
        notify: services.notify,
      },
      gateway,
      eventBus,
      intentRouter,
      storage: services.namespacedStorage(manifest.id),
      ...(sharedUI ? { ui: sharedUI } : {}),
    });

  return {
    services,
    registry,
    gateway,
    eventBus,
    intentRouter,
    registerPlugin(plugin: FamilyPlugin): void {
      registry.register(plugin);
      gateway.registerPlugin(plugin.manifest);
      void gateway.flush();
    },
    async grantPermissions(
      pluginId: string,
      permissions: Permission[],
    ): Promise<void> {
      gateway.grant(pluginId, permissions);
      await gateway.flush();
    },
    async revokePermissions(
      pluginId: string,
      permissions: Permission[],
    ): Promise<void> {
      gateway.revoke(pluginId, permissions);
      await gateway.flush();
    },
    async enablePlugin(pluginId: string): Promise<void> {
      const plugin = registry.getPlugin(pluginId);
      gateway.assertManifestAuthorized(plugin.manifest);
      const ctx = createContext(plugin.manifest);
      try {
        await registry.enable(pluginId, ctx);
      } catch (error) {
        ctx.disposeContext();
        throw error;
      }
      const job = plugin.manifest.slots.backgroundJob;
      if (job?.handler) {
        const handler = job.handler;
        services.scheduler.register(
          {
            id: `${pluginId}:${job.id}`,
            pluginId,
            intervalMs: job.intervalMs,
          },
          () => handler(ctx),
        );
      }
      gateway.setEnabled(pluginId, true);
      await gateway.flush();
    },
    async disablePlugin(pluginId: string): Promise<void> {
      services.scheduler.unregisterByPlugin(pluginId);
      await registry.disable(pluginId);
      gateway.setEnabled(pluginId, false);
      await gateway.flush();
    },
    createContext,
  };
}
