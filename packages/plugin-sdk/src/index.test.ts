import { describe, expect, it } from 'vitest';

import {
  INTENT_DEFINITIONS,
  PLUGIN_SDK_VERSION,
  isKnownIntent,
} from './index';
import pkg from '../package.json';

describe('plugin-sdk barrel', () => {
  it('version matches package.json and semver shape', () => {
    expect(PLUGIN_SDK_VERSION).toBe(pkg.version);
    expect(PLUGIN_SDK_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('re-exports runtime intent surface', () => {
    expect(Object.keys(INTENT_DEFINITIONS).sort()).toEqual([
      'ai.ask',
      'reminder.create',
      'shopping.addItems',
    ]);
    expect(isKnownIntent('ai.ask')).toBe(true);
  });
});
