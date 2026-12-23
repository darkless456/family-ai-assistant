import type { Permission, PluginManifest } from '@family-ai/plugin-sdk';
import type { PluginState } from '@family-ai/core-services';

/** Permissions that default to denied until the user grants them. */
export const SENSITIVE_PERMISSIONS: readonly Permission[] = [
  'ai.use',
  'files.read',
  'files.write',
  'notify.schedule',
];

export function isSensitivePermission(permission: Permission): boolean {
  return (SENSITIVE_PERMISSIONS as readonly string[]).includes(permission);
}

export class PermissionDeniedError extends Error {
  readonly pluginId?: string;
  readonly permission?: Permission;
  readonly missingPermissions: Permission[];

  constructor(
    message: string,
    options?: {
      pluginId?: string;
      permission?: Permission;
      missingPermissions?: Permission[];
    },
  ) {
    super(message);
    this.name = 'PermissionDeniedError';
    this.pluginId = options?.pluginId;
    this.permission = options?.permission;
    this.missingPermissions = options?.missingPermissions ?? [];
  }
}

export interface PermissionStateStore {
  listPluginStates(): Promise<PluginState[]>;
  savePluginState(state: PluginState): Promise<void>;
}

/**
 * Tracks per-plugin enablement, ordering and granted permissions.
 * State is held in memory and persisted through the injected store
 * (host `plugin_states` table) via flush().
 */
export class PermissionGateway {
  private readonly states = new Map<string, PluginState>();
  private nextOrder = 0;

  constructor(
    private readonly options?: { store?: PermissionStateStore },
  ) {}

  async load(): Promise<void> {
    if (!this.options?.store) {
      return;
    }
    const persisted = await this.options.store.listPluginStates();
    for (const state of persisted) {
      this.states.set(state.pluginId, {
        ...state,
        grantedPermissions: [...state.grantedPermissions],
      });
      this.nextOrder = Math.max(this.nextOrder, state.order + 1);
    }
  }

  registerPlugin(manifest: Pick<PluginManifest, 'id'>): PluginState {
    const existing = this.states.get(manifest.id);
    if (existing) {
      return this.clone(existing);
    }
    const state: PluginState = {
      pluginId: manifest.id,
      enabled: false,
      order: this.nextOrder,
      grantedPermissions: [],
    };
    this.nextOrder += 1;
    this.states.set(manifest.id, state);
    return this.clone(state);
  }

  setEnabled(pluginId: string, enabled: boolean): void {
    this.requireState(pluginId).enabled = enabled;
  }

  grant(pluginId: string, permissions: Permission[]): void {
    const state = this.requireState(pluginId);
    state.grantedPermissions = [
      ...new Set([...state.grantedPermissions, ...permissions]),
    ];
  }

  revoke(pluginId: string, permissions: Permission[]): void {
    const state = this.requireState(pluginId);
    const remove = new Set<string>(permissions);
    state.grantedPermissions = state.grantedPermissions.filter(
      (permission) => !remove.has(permission),
    );
  }

  has(pluginId: string, permission: Permission): boolean {
    return (
      this.states.get(pluginId)?.grantedPermissions.includes(permission) ??
      false
    );
  }

  assert(pluginId: string, permission: Permission): void {
    if (!this.has(pluginId, permission)) {
      throw new PermissionDeniedError(
        `Plugin "${pluginId}" has not been granted permission "${permission}"`,
        { pluginId, permission, missingPermissions: [permission] },
      );
    }
  }

  /** Throws unless every permission declared in the manifest is granted. */
  assertManifestAuthorized(manifest: PluginManifest): void {
    const missing = manifest.permissions.filter(
      (permission) => !this.has(manifest.id, permission),
    );
    if (missing.length > 0) {
      throw new PermissionDeniedError(
        `Plugin "${manifest.id}" is missing permissions: ${missing.join(', ')}`,
        { pluginId: manifest.id, missingPermissions: missing },
      );
    }
  }

  getGrantedPermissions(pluginId: string): Permission[] {
    return [...(this.states.get(pluginId)?.grantedPermissions ?? [])];
  }

  getState(pluginId: string): PluginState | undefined {
    const state = this.states.get(pluginId);
    return state ? this.clone(state) : undefined;
  }

  listStates(): PluginState[] {
    return [...this.states.values()]
      .sort((a, b) => a.order - b.order)
      .map((state) => this.clone(state));
  }

  async flush(): Promise<void> {
    const store = this.options?.store;
    if (!store) {
      return;
    }
    for (const state of this.states.values()) {
      await store.savePluginState(this.clone(state));
    }
  }

  private requireState(pluginId: string): PluginState {
    const state = this.states.get(pluginId);
    if (!state) {
      throw new PermissionDeniedError(
        `Unknown plugin (not registered): ${pluginId}`,
        { pluginId },
      );
    }
    return state;
  }

  private clone(state: PluginState): PluginState {
    return { ...state, grantedPermissions: [...state.grantedPermissions] };
  }
}
