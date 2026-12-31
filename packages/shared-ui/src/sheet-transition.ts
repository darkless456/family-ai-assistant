/**
 * Resolve the sheet's pixel height for entrance/exit travel. Until
 * the sheet first lays out there is no measured height, so fall back
 * to the window height: starting fully off-screen either way, and
 * the first layout (same commit, before the animation visibly
 * moves) swaps in the real height.
 */
export function resolveSheetHeight(
  measuredHeight: number,
  windowHeight: number,
): number {
  if (measuredHeight > 0) return measuredHeight;
  return windowHeight > 0 ? windowHeight : 1;
}
