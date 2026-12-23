import { ThinkingLevel } from './types';

export const THINKING_LEVELS: readonly ThinkingLevel[] = [
  'off',
  'low',
  'medium',
  'high',
  'max',
];

export function isThinkingLevel(value: unknown): value is ThinkingLevel {
  return (
    typeof value === 'string' &&
    (THINKING_LEVELS as readonly string[]).includes(value)
  );
}

/**
 * OpenAI-compatible mapping. `off` omits the parameter entirely so
 * gateways that do not understand reasoning effort simply ignore it.
 */
export function mapThinkingToOpenAIParams(
  level: ThinkingLevel | undefined,
): Record<string, unknown> {
  if (!level || level === 'off') {
    return {};
  }
  return { reasoning_effort: level === 'max' ? 'xhigh' : level };
}

/** Anthropic-style thinking-budget mapping for future native adapters. */
export function mapThinkingToBudget(
  level: ThinkingLevel | undefined,
): number {
  switch (level) {
    case 'low':
      return 1024;
    case 'medium':
      return 4096;
    case 'high':
      return 8192;
    case 'max':
      return 16384;
    case 'off':
    default:
      return 0;
  }
}
