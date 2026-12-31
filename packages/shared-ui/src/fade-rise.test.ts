import { describe, expect, it } from 'vitest';

import {
  INITIAL_FADE_RISE_ENTRANCE_STATE,
  beginFadeRiseEntrance,
  fadeRiseUsesHardwareTexture,
  finishFadeRiseEntrance,
} from './fade-rise';

describe('FadeRise entrance state', () => {
  it('starts unplayed and not animating, without texture', () => {
    expect(INITIAL_FADE_RISE_ENTRANCE_STATE).toEqual({
      played: false,
      animating: false,
    });
    expect(
      fadeRiseUsesHardwareTexture(INITIAL_FADE_RISE_ENTRANCE_STATE),
    ).toBe(false);
  });

  it('begins on first activation and enables the hardware texture', () => {
    const next = beginFadeRiseEntrance(
      INITIAL_FADE_RISE_ENTRANCE_STATE,
      true,
    );
    expect(next).toEqual({ played: true, animating: true });
    expect(fadeRiseUsesHardwareTexture(next)).toBe(true);
    // The initial constant is not mutated.
    expect(INITIAL_FADE_RISE_ENTRANCE_STATE.played).toBe(false);
  });

  it('does not begin while inactive', () => {
    const next = beginFadeRiseEntrance(
      INITIAL_FADE_RISE_ENTRANCE_STATE,
      false,
    );
    expect(next).toBe(INITIAL_FADE_RISE_ENTRANCE_STATE);
  });

  it('never replays after finishing', () => {
    const begun = beginFadeRiseEntrance(
      INITIAL_FADE_RISE_ENTRANCE_STATE,
      true,
    );
    const finished = finishFadeRiseEntrance(begun);
    expect(finished).toEqual({ played: true, animating: false });
    expect(fadeRiseUsesHardwareTexture(finished)).toBe(false);
    // Later activations are no-ops (same reference, no new animation).
    expect(beginFadeRiseEntrance(finished, true)).toBe(finished);
  });

  it('finishing when not animating is a no-op', () => {
    expect(
      finishFadeRiseEntrance(INITIAL_FADE_RISE_ENTRANCE_STATE),
    ).toBe(INITIAL_FADE_RISE_ENTRANCE_STATE);
  });
});
