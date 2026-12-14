// Whole-word keyword matching shared by "Say the occasion" and the calendar's occasion.

/** Lower case, no accents, letters and digits only, padded so a phrase matches only whole words. */
export function normalizeWords(text: string): string {
  const plain = text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  return ` ${plain} `;
}

/** Whether `words` (from `normalizeWords`) holds `phrase` as whole words. */
export function hasPhrase(words: string, phrase: string): boolean {
  return words.includes(` ${phrase} `);
}
