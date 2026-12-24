import {
  INTENT_DEFINITIONS,
  IntentEmitResult,
  IntentName,
  IntentPayloadMap,
  IntentValidationError,
  UnknownIntentError,
  getIntentDefinition,
} from '@family-ai/plugin-sdk';
import { PermissionDeniedError } from './permissions';

export type PermissionChecker = (pluginId: string, permission: string) => boolean;

export type IntentHandler<TPayload> = (
  payload: TPayload,
  sourcePluginId: string,
) => void | Promise<void>;

interface RegisteredHandler {
  ownerPluginId: string;
  handler: IntentHandler<unknown>;
}

/**
 * Routes cross-plugin intents. The host validates the intent name and
 * payload, checks the emitting plugin holds the intent's required
 * permission, then invokes the single registered target handler.
 */
export class IntentRouter {
  private readonly handlers = new Map<string, RegisteredHandler>();

  constructor(private readonly options: { permissions: PermissionChecker }) {}

  register<TName extends IntentName>(
    name: TName,
    ownerPluginId: string,
    handler: IntentHandler<IntentPayloadMap[TName]>,
  ): void {
    if (!(name in INTENT_DEFINITIONS)) {
      throw new UnknownIntentError(name);
    }
    if (this.handlers.has(name)) {
      throw new Error(
        `Intent already has a handler: ${name} (owner: ${this.handlers.get(name)?.ownerPluginId})`,
      );
    }
    this.handlers.set(name, {
      ownerPluginId,
      handler: handler as IntentHandler<unknown>,
    });
  }

  unregister(name: string, ownerPluginId: string): boolean {
    const entry = this.handlers.get(name);
    if (entry && entry.ownerPluginId === ownerPluginId) {
      this.handlers.delete(name);
      return true;
    }
    return false;
  }

  unregisterByOwner(ownerPluginId: string): string[] {
    const removed: string[] = [];
    for (const [name, entry] of this.handlers) {
      if (entry.ownerPluginId === ownerPluginId) {
        removed.push(name);
        this.handlers.delete(name);
      }
    }
    return removed;
  }

  hasHandler(name: string): boolean {
    return this.handlers.has(name);
  }

  async emit<TName extends IntentName>(
    name: TName,
    payload: IntentPayloadMap[TName],
    sourcePluginId: string,
  ): Promise<IntentEmitResult>;
  async emit(
    name: string,
    payload: unknown,
    sourcePluginId: string,
  ): Promise<IntentEmitResult>;
  async emit(
    name: string,
    payload: unknown,
    sourcePluginId: string,
  ): Promise<IntentEmitResult> {
    const definition = getIntentDefinition(name);
    if (!definition) {
      throw new UnknownIntentError(name);
    }
    const errors = definition.validate(payload);
    if (errors.length > 0) {
      throw new IntentValidationError(name, errors);
    }
    if (!this.options.permissions(sourcePluginId, definition.requiredPermission)) {
      throw new PermissionDeniedError(
        `Plugin "${sourcePluginId}" may not emit intent "${name}" (requires "${definition.requiredPermission}")`,
        {
          pluginId: sourcePluginId,
          permission: definition.requiredPermission,
          missingPermissions: [definition.requiredPermission],
        },
      );
    }
    const entry = this.handlers.get(name);
    if (!entry) {
      return { handled: false, intent: name };
    }
    await entry.handler(payload, sourcePluginId);
    return { handled: true, intent: name };
  }
}
