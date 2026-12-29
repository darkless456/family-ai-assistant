import { describe, expect, it, vi } from 'vitest';

import { EventBus, NamespacedEvents } from './event-bus';

describe('EventBus', () => {
  it('delivers payloads to specific handlers with the event name', () => {
    const bus = new EventBus();
    const handler = vi.fn();
    bus.on('chat:message', handler);

    bus.emit('chat:message', { text: 'hi' });
    bus.emit('other', {});

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith({ text: 'hi' }, 'chat:message');
  });

  it('invokes wildcard handlers for every event, after specific ones', () => {
    const bus = new EventBus();
    const order: string[] = [];
    bus.on('*', (_payload, event) => order.push(`wild:${event}`));
    bus.on('a', () => order.push('specific:a'));
    bus.on('b', () => order.push('specific:b'));

    bus.emit('a', 1);
    bus.emit('b', 2);

    expect(order).toEqual(['specific:a', 'wild:a', 'specific:b', 'wild:b']);
  });

  it('unsubscribes handlers and reports listener counts', () => {
    const bus = new EventBus();
    const off1 = bus.on('x', () => undefined);
    bus.on('x', () => undefined);
    bus.on('*', () => undefined);

    expect(bus.listenerCount('x')).toBe(2);
    expect(bus.listenerCount('*')).toBe(1);
    expect(bus.listenerCount('missing')).toBe(0);

    off1();
    off1();
    expect(bus.listenerCount('x')).toBe(1);
  });

  it('clears one event, only wildcards, or everything', () => {
    const bus = new EventBus();
    bus.on('x', () => undefined);
    bus.on('y', () => undefined);
    bus.on('*', () => undefined);

    bus.clear('x');
    expect(bus.listenerCount('x')).toBe(0);
    expect(bus.listenerCount('y')).toBe(1);

    bus.clear('*');
    expect(bus.listenerCount('*')).toBe(0);
    expect(bus.listenerCount('y')).toBe(1);

    bus.clear();
    expect(bus.listenerCount('y')).toBe(0);
  });

  it('isolates throwing handlers and reports them via onHandlerError', () => {
    const onHandlerError = vi.fn();
    const boom = new Error('boom');
    const bus = new EventBus({ onHandlerError });
    const good = vi.fn();
    bus.on('x', () => {
      throw boom;
    });
    bus.on('x', good);
    bus.on('*', () => {
      throw boom;
    });

    expect(() => bus.emit('x', 1)).not.toThrow();
    expect(good).toHaveBeenCalledTimes(1);
    expect(onHandlerError).toHaveBeenCalledTimes(2);
    expect(onHandlerError).toHaveBeenCalledWith(boom, 'x');
  });

  it('swallows handler errors silently when no reporter is configured', () => {
    const bus = new EventBus();
    bus.on('x', () => {
      throw new Error('boom');
    });
    expect(() => bus.emit('x')).not.toThrow();
  });

  it('delivers to a snapshot: unsubscribing mid-emit does not skip the current round', () => {
    const bus = new EventBus();
    const second = vi.fn();
    let offSecond: () => void = () => undefined;
    bus.on('x', () => offSecond());
    offSecond = bus.on('x', second);

    bus.emit('x');
    expect(second).toHaveBeenCalledTimes(1);

    bus.emit('x');
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe('NamespacedEvents', () => {
  it('prefixes events with the plugin id so namespaces cannot collide', () => {
    const bus = new EventBus();
    const a = new NamespacedEvents(bus, 'alpha');
    const b = new NamespacedEvents(bus, 'beta');
    const onA = vi.fn();
    const onB = vi.fn();
    a.on('ready', onA);
    b.on('ready', onB);

    a.emit('ready', 1);

    expect(onA).toHaveBeenCalledWith(1, 'alpha:ready');
    expect(onB).not.toHaveBeenCalled();
    expect(bus.listenerCount('alpha:ready')).toBe(1);
    expect(bus.listenerCount('ready')).toBe(0);
  });

  it('stops delivery after the returned unsubscribe is called', () => {
    const bus = new EventBus();
    const scoped = new NamespacedEvents(bus, 'alpha');
    const handler = vi.fn();
    const off = scoped.on('tick', handler);

    scoped.emit('tick');
    off();
    scoped.emit('tick');

    expect(handler).toHaveBeenCalledTimes(1);
    expect(bus.listenerCount('alpha:tick')).toBe(0);
  });

  it('dispose removes every scoped subscription and blocks further use', () => {
    const bus = new EventBus();
    const scoped = new NamespacedEvents(bus, 'alpha');
    const handler = vi.fn();
    scoped.on('one', handler);
    scoped.on('two', handler);

    scoped.dispose();
    scoped.emit('one');
    const off = scoped.on('three', handler);
    scoped.emit('three');
    off();
    scoped.dispose();

    expect(handler).not.toHaveBeenCalled();
    expect(bus.listenerCount('alpha:one')).toBe(0);
    expect(bus.listenerCount('alpha:two')).toBe(0);
    expect(bus.listenerCount('alpha:three')).toBe(0);
  });
});
