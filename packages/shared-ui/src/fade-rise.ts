/**
 * Pure entrance-state logic for FadeRise (see FadeRise.tsx).
 *
 * The entrance plays once, on first activation. While it runs, the
 * wrapped content stays in a hardware texture: Android renders
 * descendant elevation shadows as solid grey rects while an
 * ancestor's opacity animates (docs/2027-01-01-android-elevation-shadow.md),
 * and the texture bakes the soft shadow for the duration.
 */
export interface FadeRiseEntranceState {
  /** The one-shot entrance has been started at least once. */
  played: boolean;
  /** The entrance animation is currently running. */
  animating: boolean;
}

export const INITIAL_FADE_RISE_ENTRANCE_STATE: FadeRiseEntranceState = {
  played: false,
  animating: false,
};

/**
 * Begin the entrance when the host first activates this section.
 * Inactive, or already played, returns the state unchanged (same
 * reference) so callers can skip re-running the animation.
 */
export function beginFadeRiseEntrance(
  state: FadeRiseEntranceState,
  active: boolean,
): FadeRiseEntranceState {
  if (!active || state.played) return state;
  return { played: true, animating: true };
}

/** Mark the entrance finished; played stays set so it never replays. */
export function finishFadeRiseEntrance(
  state: FadeRiseEntranceState,
): FadeRiseEntranceState {
  if (!state.animating) return state;
  return { played: state.played, animating: false };
}

/** Hardware texture is needed exactly while the entrance runs. */
export function fadeRiseUsesHardwareTexture(
  state: FadeRiseEntranceState,
): boolean {
  return state.animating;
}
