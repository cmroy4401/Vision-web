export const WAKE_PHRASES = ['hey vision', 'ok vision', 'vision'] as const;

export const DEFAULT_VOICE = 'Kore';

export const FEMALE_VOICES = new Set(['Kore', 'Aoede', 'Leda', 'Zephyr']);

export const ALL_VOICES = [
  'Aoede',
  'Charon',
  'Kore',
  'Fenrir',
  'Puck',
  'Leda',
  'Orus',
  'Zephyr',
] as const;

export const MAX_FILE_BYTES = 100 * 1024 * 1024; // 100 MB
export const MAX_INLINE_UPLOAD_BYTES = 16 * 1024 * 1024; // 16 MB inline JSON limit for browser-to-server proxy
export const MAX_CLOUD_RULES_CHARS = 12_000;
export const MAX_PROMPT_EXTRACT_CHARS = 25_000;
export const MAX_TEXT_TOOL_ROUNDS = 6;
