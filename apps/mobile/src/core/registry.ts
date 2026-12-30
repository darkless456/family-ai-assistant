import {
  FamilyPlugin,
  PLUGIN_SDK_VERSION,
  PluginContext,
  QuickAction,
  SlotComponent,
} from '@family-ai/plugin-sdk';

/** Supported plugin SDK version of this host (the plugin-sdk package version). */
export const HOST_SDK_VERSION = PLUGIN_SDK_VERSION;

export class PluginRegistryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PluginRegistryError';
  }
}

export class PluginNotFoundError extends PluginRegistryError {
  constructor(pluginId: string) {
    super(`Plugin not found: ${pluginId}`);
    this.name = 'PluginNotFoundError';
  }
}

export class PluginCompatibilityError extends PluginRegistryError {
  constructor(pluginId: string, sdkRange: string, hostSdkVersion: string) {
    super(
      `Plugin "${pluginId}" requires host SDK "${sdkRange}", host is "${hostSdkVersion}"`,
    );
    this.name = 'PluginCompatibilityError';
  }
}

type Semver = [number, number, number];

function parseSemver(value: string): Semver | null {
  const match = value.trim().match(/^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/);
  if (!match) {
    return null;
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareSemver(a: Semver, b: Semver): number {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) {
      return a[i] - b[i];
    }
  }
  return 0;
}

function satisfiesTokenInner(version: Semver, token: string): boolean {
  const trimmed = token.trim();
  if (trimmed === '*' || trimmed === '') {
    return true;
  }
  const match = trimmed.match(/^(>=|<=|>|<|=|\^|~)?\s*(\d+\.\d+\.\d+(?:[-+].*)?)$/);
  if (!match) {
    return false;
  }
  const operator = match[1] ?? '=';
  const target = parseSemver(match[2]);
  if (!target) {
    return false;
  }
  const cmp = compareSemver(version, target);
  switch (operator) {
    case '>=':
      return cmp >= 0;
    case '<=':
      return cmp <= 0;
    case '>':
      return cmp > 0;
    case '<':
      return cmp < 0;
    case '^':
      if (cmp < 0) {
        return false;
      }
      if (target[0] > 0) {
        return version[0] === target[0];
      }
      if (target[1] > 0) {
        return version[0] === target[0] && version[1] === target[1];
      }
      return cmp === 0;
    case '~':
      return cmp >= 0 && version[0] === target[0] && version[1] === target[1];
    default:
      return cmp === 0;
  }
}

/**
 * Supports `*`, exact versions, `^`/`~`, comparators, space-separated
 * AND ranges (e.g. `>=0.1.0 <1.0.0`) and `||` alternatives.
 */
export function satisfiesSdkRange(version: string, range: string): boolean {
  const parsed = parseSemver(version);
  if (!parsed) {
    return false;
  }
  const trimmed = range.trim();
  if (trimmed === '' || trimmed === '*') {
    return true;
  }
  return trimmed.split('||').some((alternative) => {
    // Glue operators separated from their version by whitespace
    // (`>= 0.1.0`) so tokenization cannot orphan them.
    const tokens = alternative
      .replace(/([<>=~^])\s+/g, '$1')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    // An empty alternative (leading/trailing `||`) never matches;
    // `[].every(...)` would otherwise make it vacuously true.
    return (
      tokens.length > 0 &&
      tokens.every((token) => satisfiesTokenInner(parsed, token))
    );
  });
}

const PLUGIN_ID_PATTERN = /^[a-z][a-z0-9-]*$/;

export type PluginSlotName = 'route' | 'homeCard' | 'settings';

export interface HomeCardContribution {
  pluginId: string;
  component: SlotComponent;
}

export interface QuickActionContribution {
  pluginId: string;
  action: QuickAction;
}

type ContextWithDispose = PluginContext & {
  disposeContext?: () => void;
};

/**
 * Static (built-in) plugin registry for phase 1 plus lifecycle control.
 * Remote/dynamic discovery arrives in phase 2 behind the same contract.
 */
export class PluginRegistry {
  readonly hostSdkVersion: string;
  private readonly plugins = new Map<string, FamilyPlugin>();
  private readonly enabled = new Set<string>();
  private readonly contexts = new Map<string, ContextWithDispose>();

  constructor(options?: { hostSdkVersion?: string }) {
    this.hostSdkVersion = options?.hostSdkVersion ?? HOST_SDK_VERSION;
  }

  register(plugin: FamilyPlugin): void {
    const { manifest } = plugin;
    if (!PLUGIN_ID_PATTERN.test(manifest.id)) {
      throw new PluginRegistryError(
        `Invalid plugin id "${manifest.id}": expected lowercase letters, digits and hyphens`,
      );
    }
    if (this.plugins.has(manifest.id)) {
      throw new PluginRegistryError(`Plugin already registered: ${manifest.id}`);
    }
    if (!manifest.name) {
      throw new PluginRegistryError(`Plugin "${manifest.id}" must declare a name`);
    }
    if (!parseSemver(manifest.version)) {
      throw new PluginRegistryError(
        `Plugin "${manifest.id}" has invalid version "${manifest.version}" (expected x.y.z)`,
      );
    }
    if (!satisfiesSdkRange(this.hostSdkVersion, manifest.sdkRange)) {
      throw new PluginCompatibilityError(
        manifest.id,
        manifest.sdkRange,
        this.hostSdkVersion,
      );
    }
    this.plugins.set(manifest.id, plugin);
  }

  unregister(pluginId: string): void {
    this.requirePlugin(pluginId);
    if (this.enabled.has(pluginId)) {
      throw new PluginRegistryError(
        `Cannot unregister enabled plugin "${pluginId}"; disable it first`,
      );
    }
    this.plugins.delete(pluginId);
  }

  getPlugin(pluginId: string): FamilyPlugin {
    return this.requirePlugin(pluginId);
  }

  listPlugins(): FamilyPlugin[] {
    return [...this.plugins.values()];
  }

  isEnabled(pluginId: string): boolean {
    return this.enabled.has(pluginId);
  }

  listEnabledIds(): string[] {
    return [...this.enabled];
  }

  async enable(pluginId: string, ctx: PluginContext): Promise<void> {
    const plugin = this.requirePlugin(pluginId);
    if (this.enabled.has(pluginId)) {
      return;
    }
    await plugin.init?.(ctx);
    this.enabled.add(pluginId);
    this.contexts.set(pluginId, ctx as ContextWithDispose);
  }

  async disable(pluginId: string): Promise<void> {
    const plugin = this.plugins.get(pluginId);
    if (!plugin || !this.enabled.has(pluginId)) {
      return;
    }
    const ctx = this.contexts.get(pluginId);
    try {
      if (ctx) {
        await plugin.dispose?.(ctx);
      }
    } finally {
      this.enabled.delete(pluginId);
      this.contexts.delete(pluginId);
      ctx?.disposeContext?.();
    }
  }

  getSlotComponent(
    pluginId: string,
    slot: PluginSlotName,
  ): SlotComponent | undefined {
    return this.requirePlugin(pluginId).manifest.slots[slot];
  }

  collectHomeCards(): HomeCardContribution[] {
    const contributions: HomeCardContribution[] = [];
    for (const pluginId of this.enabled) {
      const component = this.plugins.get(pluginId)?.manifest.slots.homeCard;
      if (component) {
        contributions.push({ pluginId, component });
      }
    }
    return contributions;
  }

  collectQuickActions(): QuickActionContribution[] {
    const contributions: QuickActionContribution[] = [];
    for (const pluginId of this.enabled) {
      const action = this.plugins.get(pluginId)?.manifest.slots.quickAction;
      if (action) {
        contributions.push({ pluginId, action });
      }
    }
    return contributions;
  }

  private requirePlugin(pluginId: string): FamilyPlugin {
    const plugin = this.plugins.get(pluginId);
    if (!plugin) {
      throw new PluginNotFoundError(pluginId);
    }
    return plugin;
  }
}
