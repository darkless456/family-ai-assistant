import type { ComponentType } from 'react';

import type { AIServiceContract } from './contracts/ai-contract';
import type { FileServiceContract } from './contracts/files-contract';
import type { NotifyContract } from './contracts/notify-contract';
import type { NamespacedStorage } from './contracts/storage-contract';
import type { IntentName, IntentPayloadMap } from './intents';

export type KnownPermission =
  | 'ai.use'
  | 'files.read'
  | 'files.write'
  | 'notify.schedule'
  | 'shopping.manage'
  | 'backgroundJobs';

/** Known permissions plus extensible strings for future capabilities. */
export type Permission = KnownPermission | (string & {});

export interface QuickAction {
  id: string;
  label: string;
  icon?: string;
}

export type SlotComponent = ComponentType<any>;

export interface PluginBackgroundJob {
  id: string;
  intervalMs: number;
  handler?: (ctx: PluginContext) => void | Promise<void>;
}

export interface PluginSlots {
  route?: SlotComponent;
  homeCard?: SlotComponent;
  quickAction?: QuickAction;
  shareTarget?: boolean;
  settings?: SlotComponent;
  backgroundJob?: PluginBackgroundJob;
}

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  /** Host SDK version range this plugin supports, e.g. `>=0.1.0 <1.0.0`. */
  sdkRange: string;
  permissions: Permission[];
  icon?: string;
  slots: PluginSlots;
}

/** Plugin-scoped event bus: names are automatically prefixed by pluginId. */
export interface ScopedEvents {
  on(
    event: string,
    handler: (payload: any, event: string) => void,
  ): () => void;
  emit(event: string, payload?: unknown): void;
}

export interface IntentEmitResult {
  handled: boolean;
  intent: string;
}

/** Plugin-scoped intent emitter/handler registry; the host validates and routes. */
export interface ScopedIntents {
  emit<TName extends IntentName>(
    name: TName,
    payload: IntentPayloadMap[TName],
  ): Promise<IntentEmitResult>;
  emit(
    name: string,
    payload?: unknown,
  ): Promise<IntentEmitResult>;
  /** Handle an intent emitted by another plugin. Returns an unsubscribe fn. */
  on<TName extends IntentName>(
    name: TName,
    handler: (
      payload: IntentPayloadMap[TName],
      sourcePluginId: string,
    ) => void | Promise<void>,
  ): () => void;
}

/**
 * Host design-system components shared with plugins. Concrete
 * components are injected by the host shell; absent slots stay undefined.
 */
export interface SharedUIComponents {
  Card?: SlotComponent;
  Button?: SlotComponent;
  EmptyState?: SlotComponent;
}

export interface PluginContext {
  pluginId: string;
  manifest: PluginManifest;
  ai: AIServiceContract;
  files: FileServiceContract;
  notify: NotifyContract;
  /** Automatically isolated to this plugin's namespace / table prefix. */
  storage: NamespacedStorage;
  events: ScopedEvents;
  intents: ScopedIntents;
  ui: SharedUIComponents;
  hasPermission(permission: Permission): boolean;
}

export interface FamilyPlugin {
  manifest: PluginManifest;
  init?(ctx: PluginContext): void | Promise<void>;
  dispose?(ctx: PluginContext): void | Promise<void>;
}
