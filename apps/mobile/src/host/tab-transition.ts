import type { HostTabId } from './TabBar';

/** Left-to-right tab order, used to pick the crossfade direction. */
export const TAB_ORDER: readonly HostTabId[] = ['family', 'chat', 'me'];

/**
 * How far (dp) the incoming/outgoing tab pages travel during the
 * crossfade. At 12dp on a 240ms ease-out the move finished inside the
 * first few frames and read as an instant swap on device; 30dp keeps
 * the shift perceptible for the whole transition without turning tab
 * switches into page pushes.
 */
export const TAB_SLIDE_DISTANCE = 30;

export interface TabTransition {
  from: HostTabId;
  to: HostTabId;
  /** +1 moving right (family -> chat -> me), -1 moving left. */
  direction: 1 | -1;
}

export function tabIndexOf(tab: HostTabId): number {
  return TAB_ORDER.indexOf(tab);
}

/** Crossfade direction for from -> to; same-tab defaults to +1. */
export function tabDirection(from: HostTabId, to: HostTabId): 1 | -1 {
  return tabIndexOf(to) >= tabIndexOf(from) ? 1 : -1;
}

/**
 * Whether a tab page should render into a hardware texture now.
 * Android turns descendant elevation shadows into solid grey rects
 * while an ancestor's opacity animates
 * (docs/2027-01-01-android-elevation-shadow.md); the texture bakes
 * the settled page so the crossfade fades soft shadows as one
 * piece. Settled pages are fully opaque and need no texture, which
 * also keeps the idle cost at zero.
 */
export function tabPageUsesHardwareTexture(
  transition: TabTransition | null,
): boolean {
  return transition !== null;
}
