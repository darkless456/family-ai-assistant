/**
 * Host bootstrap: bind platform adapters, build the host core, seed the
 * env-configured default AI gateway (apps/mobile/.env.*), then register and
 * enable the built-in plugins.
 *
 * Env vars are read via literal `process.env.EXPO_PUBLIC_...` member access so
 * Expo can inline them at bundle time. They are a self-hosted (BYOK) dev
 * convenience: the key is copied into SecureStore by AIService.createProfile
 * and never exposed to plugins. User-entered keys belong in host settings.
 */
import { createHostCore, type HostCore } from '../core';
import {
  createFileServiceDeps,
  createKeyValueAdapter,
  createSqlAdapter,
  secureStoreAdapter,
} from '../platform/adapters';

import { builtinPlugins } from './plugins';

export type HostBootstrap = HostCore;

let bootstrapPromise: Promise<HostBootstrap> | null = null;

async function seedEnvGatewayProfile(core: HostCore): Promise<void> {
  const baseUrl = process.env.EXPO_PUBLIC_AI_API_BASE_URL?.trim();
  const apiKey = process.env.EXPO_PUBLIC_AI_API_KEY?.trim();
  if (!baseUrl || !apiKey) {
    return;
  }
  const normalizedBaseUrl = baseUrl.replace(/\/+$/, '');
  const profiles = await core.services.ai.getProfiles();
  const alreadySeeded = profiles.some(
    (profile) => profile.baseUrl.replace(/\/+$/, '') === normalizedBaseUrl,
  );
  if (alreadySeeded) {
    return;
  }
  await core.services.ai.createProfile({
    name: '默认网关（env）',
    baseUrl: normalizedBaseUrl,
    apiKey,
  });
}

async function registerBuiltinPlugins(core: HostCore): Promise<void> {
  for (const plugin of builtinPlugins) {
    try {
      core.registerPlugin(plugin);
      // Phase 1 dev wiring: grant the manifest's declared permissions so the
      // plugin can enable. The plugin-manager UX for per-permission grants
      // lands with the host shell settings.
      await core.grantPermissions(
        plugin.manifest.id,
        plugin.manifest.permissions,
      );
      await core.enablePlugin(plugin.manifest.id);
    } catch (error) {
      console.warn(
        `Failed to enable plugin "${plugin.manifest.id}":`,
        error instanceof Error ? error.message : error,
      );
    }
  }
}

async function bootstrapHost(): Promise<HostBootstrap> {
  const db = await createSqlAdapter();
  const core = await createHostCore({
    db,
    keyValue: createKeyValueAdapter(),
    secureStore: secureStoreAdapter,
    fileService: createFileServiceDeps(db),
  });
  await seedEnvGatewayProfile(core);
  await registerBuiltinPlugins(core);
  return core;
}

/** Memoized host singleton; a failed bootstrap may be retried. */
export function getHost(): Promise<HostBootstrap> {
  bootstrapPromise ??= bootstrapHost().catch((error: unknown) => {
    bootstrapPromise = null;
    throw error;
  });
  return bootstrapPromise;
}
