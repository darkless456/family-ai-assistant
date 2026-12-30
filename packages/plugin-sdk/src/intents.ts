/**
 * Cross-plugin intent catalog. Intent names and payload shapes live in
 * the host contract; adding an intent here never changes existing plugins.
 * Plugins may also augment IntentPayloadMap via declaration merging for
 * plugin-owned intents, but host-known intents are validated below.
 */
export interface IntentPayloadMap {
  'reminder.create': { title: string; at?: string; note?: string };
  'shopping.addItems': {
    items: { name: string; quantity?: number }[];
  };
  'ai.ask': { prompt: string; sessionId?: string };
}

export type IntentName = keyof IntentPayloadMap;

export interface IntentDefinition {
  /** Permission the emitting plugin must hold for the host to route it. */
  requiredPermission: string;
  /** Returns a list of validation errors; empty means valid. */
  validate(payload: unknown): string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireNonEmptyString(
  record: Record<string, unknown>,
  field: string,
  errors: string[],
): void {
  const value = record[field];
  if (typeof value !== 'string' || value.trim() === '') {
    errors.push(`${field} must be a non-empty string`);
  }
}

export const INTENT_DEFINITIONS: {
  [K in IntentName]: IntentDefinition;
} = {
  'reminder.create': {
    requiredPermission: 'notify.schedule',
    validate(payload: unknown): string[] {
      if (!isRecord(payload)) {
        return ['payload must be an object'];
      }
      const errors: string[] = [];
      requireNonEmptyString(payload, 'title', errors);
      if (payload.at !== undefined && typeof payload.at !== 'string') {
        errors.push('at must be an ISO string when provided');
      }
      if (payload.note !== undefined && typeof payload.note !== 'string') {
        errors.push('note must be a string when provided');
      }
      return errors;
    },
  },
  'shopping.addItems': {
    requiredPermission: 'shopping.manage',
    validate(payload: unknown): string[] {
      if (!isRecord(payload)) {
        return ['payload must be an object'];
      }
      if (!Array.isArray(payload.items) || payload.items.length === 0) {
        return ['items must be a non-empty array'];
      }
      const errors: string[] = [];
      payload.items.forEach((item, index) => {
        if (!isRecord(item)) {
          errors.push(`items[${index}] must be an object`);
          return;
        }
        requireNonEmptyString(item, 'name', errors);
        if (
          item.quantity !== undefined &&
          (typeof item.quantity !== 'number' ||
            !Number.isFinite(item.quantity) ||
            item.quantity <= 0)
        ) {
          errors.push(`items[${index}].quantity must be a positive number`);
        }
      });
      return errors;
    },
  },
  'ai.ask': {
    requiredPermission: 'ai.use',
    validate(payload: unknown): string[] {
      if (!isRecord(payload)) {
        return ['payload must be an object'];
      }
      const errors: string[] = [];
      requireNonEmptyString(payload, 'prompt', errors);
      if (
        payload.sessionId !== undefined &&
        typeof payload.sessionId !== 'string'
      ) {
        errors.push('sessionId must be a string when provided');
      }
      return errors;
    },
  },
};

/** Own-property lookup: `in`/indexing would leak Object.prototype members. */
function ownIntentDefinition(name: string): IntentDefinition | undefined {
  return Object.prototype.hasOwnProperty.call(INTENT_DEFINITIONS, name)
    ? (INTENT_DEFINITIONS as Record<string, IntentDefinition>)[name]
    : undefined;
}

export function getIntentDefinition(
  name: string,
): IntentDefinition | undefined {
  return ownIntentDefinition(name);
}

export function isKnownIntent(name: string): name is IntentName {
  return ownIntentDefinition(name) !== undefined;
}

export class IntentValidationError extends Error {
  readonly intent: string;
  readonly errors: string[];

  constructor(intent: string, errors: string[]) {
    super(`Invalid intent "${intent}": ${errors.join('; ')}`);
    this.name = 'IntentValidationError';
    this.intent = intent;
    this.errors = errors;
  }
}

export class UnknownIntentError extends Error {
  readonly intent: string;

  constructor(intent: string) {
    super(`Unknown intent: ${intent}`);
    this.name = 'UnknownIntentError';
    this.intent = intent;
  }
}
