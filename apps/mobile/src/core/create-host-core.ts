import {
  CoreServices,
  CreateCoreServicesOptions,
  createCoreServices,
} from '../services';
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
      // Already enabled: a true no-op. The registry guards double-init,
      // but job registration below must not run again (duplicate job id).
      if (registry.isEnabled(pluginId)) {
        return;
      }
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
        try {
          services.scheduler.register(
            {
              id: `${pluginId}:${job.id}`,
              pluginId,
              intervalMs: job.intervalMs,
            },
            () => handler(ctx),
          );
        } catch (error) {
          // Roll back the half-enabled plugin so registry, gateway and
          // scheduler never disagree about its state.
          await registry.disable(pluginId).catch(() => undefined);
          throw error;
        }
      }
      gateway.setEnabled(pluginId, true);
      await gateway.flush();
    },
    async disablePlugin(pluginId: string): Promise<void> {
      services.scheduler.unregisterByPlugin(pluginId);
      let failure: unknown;
      let hasFailure = false;
      try {
        await registry.disable(pluginId);
      } catch (error) {
        failure = error;
        hasFailure = true;
      }
      // The gateway flag must clear even when dispose throws (the
      // registry already cleaned up in its finally), otherwise it
      // keeps reporting the plugin enabled after a failed disable.
      gateway.setEnabled(pluginId, false);
      try {
        await gateway.flush();
      } catch (error) {
        if (!hasFailure) {
          failure = error;
          hasFailure = true;
        }
      }
      if (hasFailure) {
        throw failure;
      }
    },
    createContext,
  };
}
