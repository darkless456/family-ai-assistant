import { describe, expect, it } from 'vitest';

import { satisfiesSdkRange } from './registry';

describe('satisfiesSdkRange', () => {
  it('accepts wildcards and exact versions', () => {
    expect(satisfiesSdkRange('0.1.0', '*')).toBe(true);
    expect(satisfiesSdkRange('0.1.0', '=0.1.0')).toBe(true);
    expect(satisfiesSdkRange('0.1.0', '0.1.0')).toBe(true);
    expect(satisfiesSdkRange('0.2.0', '=0.1.0')).toBe(false);
  });

  it('evaluates comparator ranges (AND within a group)', () => {
    expect(satisfiesSdkRange('0.1.0', '>=0.1.0 <1.0.0')).toBe(true);
    expect(satisfiesSdkRange('0.1.0', '>=0.2.0 <1.0.0')).toBe(false);
    expect(satisfiesSdkRange('1.0.0', '>=0.1.0 <1.0.0')).toBe(false);
    expect(satisfiesSdkRange('1.0.0', '>0.1.0')).toBe(true);
    expect(satisfiesSdkRange('0.1.0', '<=0.1.0')).toBe(true);
  });

  it('supports || alternatives', () => {
    expect(satisfiesSdkRange('0.1.0', '>=1.0.0 || =0.1.0')).toBe(true);
    expect(satisfiesSdkRange('0.5.0', '>=1.0.0 || =0.1.0')).toBe(false);
  });

  it('locks minor for ^0.x and stays in major for ^x', () => {
    expect(satisfiesSdkRange('0.1.9', '^0.1.0')).toBe(true);
    expect(satisfiesSdkRange('0.2.0', '^0.1.0')).toBe(false);
    expect(satisfiesSdkRange('1.9.9', '^1.2.0')).toBe(true);
    expect(satisfiesSdkRange('2.0.0', '^1.2.0')).toBe(false);
  });

  it('supports ~ patches', () => {
    expect(satisfiesSdkRange('0.1.9', '~0.1.0')).toBe(true);
    expect(satisfiesSdkRange('0.2.0', '~0.1.0')).toBe(false);
  });

  it('rejects garbage ranges and versions', () => {
    expect(satisfiesSdkRange('0.1.0', 'latest')).toBe(false);
    expect(satisfiesSdkRange('not-a-version', '*')).toBe(false);
  });
});
