import { describe, expect, it } from 'vitest';

import {
  THINKING_LEVELS,
  isThinkingLevel,
  mapThinkingToBudget,
  mapThinkingToOpenAIParams,
} from './thinking';

describe('thinking levels', () => {
  it('lists the five UI levels in order', () => {
    expect([...THINKING_LEVELS]).toEqual(['off', 'low', 'medium', 'high', 'max']);
  });

  it('recognizes only known levels', () => {
    expect(isThinkingLevel('high')).toBe(true);
    expect(isThinkingLevel('xhigh')).toBe(false);
    expect(isThinkingLevel(undefined)).toBe(false);
    expect(isThinkingLevel(3)).toBe(false);
  });
});

describe('mapThinkingToOpenAIParams', () => {
  it('omits the parameter when off or unset', () => {
    expect(mapThinkingToOpenAIParams(undefined)).toEqual({});
    expect(mapThinkingToOpenAIParams('off')).toEqual({});
  });

  it('passes low/medium/high through as reasoning_effort', () => {
    expect(mapThinkingToOpenAIParams('low')).toEqual({ reasoning_effort: 'low' });
    expect(mapThinkingToOpenAIParams('medium')).toEqual({
      reasoning_effort: 'medium',
    });
    expect(mapThinkingToOpenAIParams('high')).toEqual({ reasoning_effort: 'high' });
  });

  it('maps max to xhigh', () => {
    expect(mapThinkingToOpenAIParams('max')).toEqual({ reasoning_effort: 'xhigh' });
  });
});

describe('mapThinkingToBudget', () => {
  it('maps levels to Anthropic-style budgets', () => {
    expect(mapThinkingToBudget('off')).toBe(0);
    expect(mapThinkingToBudget('low')).toBe(1024);
    expect(mapThinkingToBudget('medium')).toBe(4096);
    expect(mapThinkingToBudget('high')).toBe(8192);
    expect(mapThinkingToBudget('max')).toBe(16384);
    expect(mapThinkingToBudget(undefined)).toBe(0);
  });
});
