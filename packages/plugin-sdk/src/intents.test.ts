import { describe, expect, it } from 'vitest';

import {
  INTENT_DEFINITIONS,
  IntentValidationError,
  UnknownIntentError,
  getIntentDefinition,
  isKnownIntent,
} from './intents';

describe('intent catalog', () => {
  it('knows the three host intents with their permissions', () => {
    expect(isKnownIntent('reminder.create')).toBe(true);
    expect(isKnownIntent('shopping.addItems')).toBe(true);
    expect(isKnownIntent('ai.ask')).toBe(true);
    expect(isKnownIntent('unknown.intent')).toBe(false);
    expect(getIntentDefinition('reminder.create')?.requiredPermission).toBe(
      'notify.schedule',
    );
    expect(getIntentDefinition('shopping.addItems')?.requiredPermission).toBe(
      'shopping.manage',
    );
    expect(getIntentDefinition('ai.ask')?.requiredPermission).toBe('ai.use');
    expect(getIntentDefinition('nope')).toBeUndefined();
  });

  it('validates reminder.create payloads', () => {
    const validate = INTENT_DEFINITIONS['reminder.create'].validate;
    expect(validate({ title: '买菜' })).toEqual([]);
    expect(validate({ title: '买菜', at: '2026-12-26T09:00' })).toEqual([]);
    expect(validate({ title: '  ' })).not.toEqual([]);
    expect(validate({ title: 'x', at: 123 })).not.toEqual([]);
    expect(validate(null)).not.toEqual([]);
    expect(validate({ title: 'x', note: 42 })).toEqual([
      'note must be a string when provided',
    ]);
    expect(validate('nope')).toEqual(['payload must be an object']);
    expect(validate([1, 2])).toEqual(['payload must be an object']);
  });

  it('validates shopping.addItems payloads', () => {
    const validate = INTENT_DEFINITIONS['shopping.addItems'].validate;
    expect(validate({ items: [{ name: '牛奶', quantity: 2 }] })).toEqual([]);
    expect(validate({ items: [{ name: '牛奶' }] })).toEqual([]);
    expect(validate({ items: [] })).not.toEqual([]);
    expect(validate({ items: [{ name: '牛奶', quantity: 0 }] })).not.toEqual([]);
    expect(validate({ items: [{ quantity: 1 }] })).not.toEqual([]);
    expect(validate('nope')).toEqual(['payload must be an object']);
    expect(validate({ items: '牛奶' })).toEqual([
      'items must be a non-empty array',
    ]);
    expect(validate({ items: [42] })).toEqual(['items[0] must be an object']);
    expect(validate({ items: [{ name: '牛奶', quantity: -1 }] })).toEqual([
      'items[0].quantity must be a positive number',
    ]);
    expect(validate({ items: [{ name: '牛奶', quantity: '2' }] })).not.toEqual(
      [],
    );
  });

  it('validates ai.ask payloads', () => {
    const validate = INTENT_DEFINITIONS['ai.ask'].validate;
    expect(validate({ prompt: '你好' })).toEqual([]);
    expect(validate({ prompt: '你好', sessionId: 's1' })).toEqual([]);
    expect(validate({ prompt: '' })).not.toEqual([]);
    expect(validate({})).not.toEqual([]);
    expect(validate({ prompt: '   ' })).not.toEqual([]);
    expect(validate({ prompt: '你好', sessionId: 7 })).toEqual([
      'sessionId must be a string when provided',
    ]);
    expect(validate(null)).toEqual(['payload must be an object']);
  });

  it('formats IntentValidationError messages', () => {
    const error = new IntentValidationError('ai.ask', ['prompt must be a non-empty string']);
    expect(error.intent).toBe('ai.ask');
    expect(error.message).toContain('Invalid intent "ai.ask"');
    expect(error.message).toContain('prompt must be a non-empty string');
  });

  it('formats UnknownIntentError messages', () => {
    const error = new UnknownIntentError('foo.bar');
    expect(error.intent).toBe('foo.bar');
    expect(error.message).toBe('Unknown intent: foo.bar');
  });

  it('every catalog intent has a permission and a validator', () => {
    for (const [name, definition] of Object.entries(INTENT_DEFINITIONS)) {
      expect(definition.requiredPermission, name).not.toBe('');
      expect(typeof definition.validate, name).toBe('function');
    }
  });
});
