/**
 * Curated Unicode emoji catalog for the composer panel: family-life
 * everyday picks only (vs. shipping the full Unicode set). Emojis are
 * plain text — they ride along in `draftText`/message text, need no
 * storage or gateway change, and render natively in RN `Text`.
 */
export interface EmojiCategory {
  label: string;
  emojis: readonly string[];
}

export const EMOJI_CATEGORIES: readonly EmojiCategory[] = [
  {
    label: '常用',
    emojis: [
      '😀', '😁', '😂', '🤣', '😊', '😍', '😘', '😎', '🥳', '😴',
      '🤔', '😐', '🙄', '🥺', '😭', '😡', '👍', '👎', '🙏', '👏',
      '❤️', '💔', '💯', '🔥', '✨', '🎉',
    ],
  },
  {
    label: '笑脸',
    emojis: [
      '😄', '😃', '😆', '😅', '🙂', '🙃', '😉', '😇', '🥰', '🤩',
      '😗', '😙', '😋', '😛', '😜', '🤪', '😝', '🤑', '🤗', '🤭',
      '🤫', '😌', '😔', '😪', '🥴', '🤯',
    ],
  },
  {
    label: '手势与人物',
    emojis: [
      '👌', '🤞', '🤟', '🙌', '👐', '🤝', '💪', '✍️', '👨', '👩',
      '👴', '👵', '👦', '👧', '🧑', '👶', '🧓', '👮', '👷', '🙋',
      '🙆', '🙅', '💁', '🙎',
    ],
  },
  {
    label: '动物',
    emojis: [
      '🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼', '🐨', '🐯',
      '🦁', '🐮', '🐷', '🐸', '🐵', '🐔', '🦆', '🦉', '🐢', '🐟',
      '🦋', '🐝', '🐞', '🦄',
    ],
  },
  {
    label: '食物',
    emojis: [
      '🍎', '🍊', '🍌', '🍉', '🍇', '🍓', '🍒', '🍑', '🥭', '🍍',
      '🥥', '🥕', '🌽', '🍞', '🥐', '🍔', '🍟', '🍕', '🍜', '🍚',
      '🍦', '🍰', '🎂', '☕', '🍵', '🍺',
    ],
  },
  {
    label: '生活',
    emojis: [
      '🏠', '🚗', '✈️', '🚲', '📱', '💻', '🎮', '🎵', '🎬', '📚',
      '✏️', '📝', '💡', '💰', '🎁', '🎊', '🧧', '⚽', '🏀', '🎾',
      '🏃', '🧺', '🛋️', '🚿',
    ],
  },
  {
    label: '自然与心意',
    emojis: [
      '☀️', '🌙', '⭐', '🌈', '☁️', '🌧️', '❄️', '💧', '🌸', '🌻',
      '🌹', '🍀', '🌲', '🌊', '🏔️', '🌍', '🎈', '💎', '🔑', '📷',
      '💖', '💛', '💚', '💙', '💜', '🤎',
    ],
  },
];
