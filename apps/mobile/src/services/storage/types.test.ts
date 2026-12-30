import { afterEach, describe, expect, it, vi } from 'vitest';

import { StorageError, generateId } from './types';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('generateId', () => {
  it('prefixes a randomUUID when WebCrypto is available', () => {
    const id = generateId('gw');
    expect(id).toMatch(
      /^gw_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
  });

  it('defaults the prefix to "id"', () => {
    expect(generateId()).toMatch(/^id_/);
  });

  it('falls back to timestamp+counter+random when crypto is missing', () => {
    vi.stubGlobal('crypto', undefined);
    const first = generateId('att');
    const second = generateId('att');
    expect(first).toMatch(/^att_[0-9a-z]+_[0-9a-z]+_[0-9a-z]+$/);
    // The counter guarantees uniqueness even within the same millisecond.
    expect(second).not.toBe(first);
  });

  it('produces unique ids across many calls', () => {
    const ids = new Set(Array.from({ length: 500 }, () => generateId('x')));
    expect(ids.size).toBe(500);
  });
});

describe('StorageError', () => {
  it('is an Error carrying its message', () => {
    const error = new StorageError('disk full');
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('StorageError');
    expect(error.message).toBe('disk full');
  });
});

describe('generateId fallback determinism', () => {
  it('uses timestamp+counter when crypto exists without randomUUID', () => {
    vi.stubGlobal('crypto', {});
    const ids = [generateId('att'), generateId('att')];
    expect(ids[0]).toMatch(/^att_[0-9a-z]+_[0-9a-z]+_[0-9a-z]+$/);
    expect(ids[1]).not.toBe(ids[0]);
  });

  it('fallback ids are exact under stubbed Date.now/Math.random', () => {
    vi.stubGlobal('crypto', undefined);
    vi.spyOn(Date, 'now').mockReturnValue(1296); // '100' in base36
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    // (0.5).toString(36) === '0.i', slice(2,10) === 'i'; the counter is
    // module-global, so assert relative increment, not absolute values.
    const first = generateId('att');
    const second = generateId('att');
    const parse = (id: string) => id.split('_');
    expect(parse(first)).toHaveLength(4);
    expect(parse(first)[0]).toBe('att');
    expect(parse(first)[1]).toBe('100');
    expect(parse(first)[3]).toBe('i');
    expect(Number.parseInt(parse(second)[2], 36)).toBe(
      Number.parseInt(parse(first)[2], 36) + 1,
    );
    vi.restoreAllMocks();
  });

  it('empty prefix is kept verbatim (only undefined defaults)', () => {
    expect(generateId('')).toMatch(/^_/);
  });

  it('randomUUID is invoked with crypto as this', () => {
    vi.stubGlobal('crypto', {
      tag: 'tagged',
      randomUUID(this: { tag: string }) {
        return this.tag;
      },
    });
    expect(generateId('gw')).toBe('gw_tagged');
  });
});
