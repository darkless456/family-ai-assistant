import type { ScopedEvents } from '@family-ai/plugin-sdk';

export type EventHandler = (payload: any, event: string) => void;

export interface EventBusOptions {
  onHandlerError?: (error: unknown, event: string) => void;
}

/**
 * Synchronous in-process event bus. Handler errors are isolated: one
 * throwing handler never prevents delivery to the remaining handlers.
 * Cross-plugin communication should use IntentRouter, not bare events.
 */
export class EventBus {
  private readonly handlers = new Map<string, Set<EventHandler>>();
  private readonly wildcardHandlers = new Set<EventHandler>();

  constructor(private readonly options?: EventBusOptions) {}

  on(event: string, handler: EventHandler): () => void {
    if (event === '*') {
      this.wildcardHandlers.add(handler);
      return () => {
        this.wildcardHandlers.delete(handler);
      };
    }
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler);
    return () => {
      set.delete(handler);
    };
  }

  emit(event: string, payload?: unknown): void {
    const specific = this.handlers.get(event);
    if (specific) {
      for (const handler of [...specific]) {
        this.invoke(handler, payload, event);
      }
    }
    for (const handler of [...this.wildcardHandlers]) {
      this.invoke(handler, payload, event);
    }
  }

  listenerCount(event: string): number {
    if (event === '*') {
      return this.wildcardHandlers.size;
    }
    return this.handlers.get(event)?.size ?? 0;
  }

  clear(event?: string): void {
    if (event === undefined) {
      this.handlers.clear();
      this.wildcardHandlers.clear();
      return;
    }
    if (event === '*') {
      this.wildcardHandlers.clear();
      return;
    }
    this.handlers.delete(event);
  }

  private invoke(handler: EventHandler, payload: unknown, event: string): void {
    try {
      handler(payload, event);
    } catch (error) {
      this.options?.onHandlerError?.(error, event);
    }
  }
}

/**
 * Plugin-scoped view of the bus: every event name is prefixed with the
 * pluginId, so a plugin's own events cannot collide with another's.
 * dispose() removes every subscription made through this scope.
 */
export class NamespacedEvents implements ScopedEvents {
  private readonly prefix: string;
  private readonly unsubscribes = new Set<() => void>();
  private disposed = false;

  constructor(
    private readonly bus: EventBus,
    pluginId: string,
  ) {
    this.prefix = `${pluginId}:`;
  }

  on(event: string, handler: EventHandler): () => void {
    if (this.disposed) {
      return () => undefined;
    }
    const unsubscribe = this.bus.on(this.prefix + event, handler);
    const wrapped = (): void => {
      unsubscribe();
      this.unsubscribes.delete(wrapped);
    };
    this.unsubscribes.add(wrapped);
    return wrapped;
  }

  emit(event: string, payload?: unknown): void {
    if (this.disposed) {
      return;
    }
    this.bus.emit(this.prefix + event, payload);
  }

  dispose(): void {
    this.disposed = true;
    for (const unsubscribe of [...this.unsubscribes]) {
      unsubscribe();
    }
    this.unsubscribes.clear();
  }
}
