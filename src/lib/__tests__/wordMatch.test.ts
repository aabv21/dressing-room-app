import { hasPhrase, normalizeWords } from '../wordMatch';

test('normalizing drops accents, case and punctuation, and pads the words', () => {
  expect(normalizeWords('¡Reunión, 1:1!')).toBe(' reunion 1 1 ');
  expect(normalizeWords('  Gym 💪  ')).toBe(' gym ');
  expect(normalizeWords('')).toBe('  ');
});

test('a phrase matches whole words only', () => {
  expect(hasPhrase(' home office ', 'office')).toBe(true);
  expect(hasPhrase(' home office ', 'home office')).toBe(true);
  expect(hasPhrase(' officer ', 'office')).toBe(false);
});
