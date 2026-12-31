import { describe, expect, it } from 'vitest';

import {
  TAB_ORDER,
  TAB_SLIDE_DISTANCE,
  tabDirection,
  tabIndexOf,
  tabPageUsesHardwareTexture,
} from './tab-transition';

describe('host tab transition', () => {
  it('orders tabs left-to-right as family, chat, me', () => {
    expect([...TAB_ORDER]).toEqual(['family', 'chat', 'me']);
    expect(tabIndexOf('family')).toBe(0);
    expect(tabIndexOf('chat')).toBe(1);
    expect(tabIndexOf('me')).toBe(2);
  });

  it('picks +1 for rightward moves and -1 for leftward moves', () => {
    expect(tabDirection('family', 'chat')).toBe(1);
    expect(tabDirection('chat', 'me')).toBe(1);
    expect(tabDirection('family', 'me')).toBe(1);
    expect(tabDirection('chat', 'family')).toBe(-1);
    expect(tabDirection('me', 'chat')).toBe(-1);
    expect(tabDirection('me', 'family')).toBe(-1);
  });

  it('defaults same-tab direction to +1', () => {
    expect(tabDirection('chat', 'chat')).toBe(1);
    expect(tabDirection('me', 'me')).toBe(1);
  });

  it('uses a hardware texture only while a tab transition runs', () => {
    // Regression pin for the Android elevation-shadow grey-rect bug
    // (docs/2027-01-01-android-elevation-shadow.md): the texture
    // must be on during the opacity crossfade and off when settled.
    expect(tabPageUsesHardwareTexture(null)).toBe(false);
    expect(
      tabPageUsesHardwareTexture({
        from: 'chat',
        to: 'family',
        direction: -1,
      }),
    ).toBe(true);
    expect(
      tabPageUsesHardwareTexture({ from: 'family', to: 'me', direction: 1 }),
    ).toBe(true);
  });

  it('keeps the slide distance perceptible but below a page push', () => {
    // 12dp was effectively invisible over the shared page ground;
    // the value is pinned so tuning it back down fails loudly here.
    expect(TAB_SLIDE_DISTANCE).toBe(30);
    expect(TAB_SLIDE_DISTANCE).toBeGreaterThan(0);
  });
});
