import { describe, expect, it } from 'vitest';

import { EMOJI_CATEGORIES } from './emojis';

// EmojiPanel keys rows by category label and tiles by emoji itself, so
// duplicate labels/emojis would collide React keys; every entry must
// also be exactly one grapheme cluster (multi-codepoint sequences like
// ❤️ / ✍️ / ☀️ count as one).

function graphemes(text: string): string[] {
  return [...new Intl.Segmenter('und', { granularity: 'grapheme' }).segment(text)].map(
    (part) => part.segment,
  );
}

describe('EMOJI_CATEGORIES', () => {
  it('has unique non-empty labels and non-empty categories', () => {
    expect(EMOJI_CATEGORIES.length).toBeGreaterThan(0);
    const labels = EMOJI_CATEGORIES.map((category) => category.label);
    expect(new Set(labels).size).toBe(labels.length);
    for (const category of EMOJI_CATEGORIES) {
      expect(category.label.trim()).not.toBe('');
      expect(category.label.trim()).toBe(category.label);
      expect(category.emojis.length).toBeGreaterThan(0);
    }
  });

  it('every emoji is globally unique, trimmed and a single grapheme', () => {
    const all = EMOJI_CATEGORIES.flatMap((category) => category.emojis);
    expect(all.length).toBeGreaterThan(100);
    expect(new Set(all).size).toBe(all.length);
    for (const emoji of all) {
      expect(emoji.trim()).toBe(emoji);
      expect(emoji).not.toBe('');
      expect(graphemes(emoji), emoji).toHaveLength(1);
      expect(/\s/u.test(emoji), emoji).toBe(false);
    }
  });
});
