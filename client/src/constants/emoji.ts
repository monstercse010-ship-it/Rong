export const FIXED_EMOJI_LIST = [
  '🌹',
  '🎖',
  '🏳️',
  '🫱🏼‍🫲🏻',
  '🫡',
  '🍸',
  '🦴',
  '🍌',
  '👏',
  '🖕',
  '🫦',
] as const;

export type AllowedEmoji = (typeof FIXED_EMOJI_LIST)[number];
