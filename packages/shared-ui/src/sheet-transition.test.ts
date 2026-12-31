import { describe, expect, it } from 'vitest';

import { resolveSheetHeight } from './sheet-transition';

describe('resolveSheetHeight', () => {
  it('prefers the measured sheet height', () => {
    expect(resolveSheetHeight(640, 2400)).toBe(640);
    expect(resolveSheetHeight(1, 2400)).toBe(1);
  });

  it('falls back to the window height before first layout', () => {
    expect(resolveSheetHeight(0, 2400)).toBe(2400);
    expect(resolveSheetHeight(-5, 1170)).toBe(1170);
  });

  it('never resolves to a non-positive travel distance', () => {
    expect(resolveSheetHeight(0, 0)).toBe(1);
    expect(resolveSheetHeight(0, -100)).toBe(1);
  });
});
