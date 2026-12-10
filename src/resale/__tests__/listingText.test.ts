import { translate, type MessageKey } from '../../i18n';
import { listingText } from '../listingText';

const DRAFT = { title: 'Navy straight jeans', lines: ['Classic straight jeans.', 'Easy to pair with sneakers.'] };
const en = (key: MessageKey, params?: Readonly<Record<string, string | number>>): string => translate('en', key, params);
const es = (key: MessageKey, params?: Readonly<Record<string, string | number>>): string => translate('es', key, params);

test('adds the size, the brand and a condition to fill in under Claude’s lines', () => {
  expect(listingText(DRAFT, { brand: 'Acme', size: 'M' }, en)).toEqual({
    title: 'Acme · Navy straight jeans',
    description: 'Classic straight jeans.\nEasy to pair with sneakers.\nSize: M\nBrand: Acme\nCondition: [describe it]',
  });
});

test('a piece without size or brand keeps three lines', () => {
  expect(listingText(DRAFT, { brand: null, size: null }, es)).toEqual({
    title: 'Navy straight jeans',
    description: 'Classic straight jeans.\nEasy to pair with sneakers.\nEstado: [descríbelo]',
  });
});

test('a brand that would push the title past 60 characters stays in the description only', () => {
  const { title, description } = listingText(DRAFT, { brand: 'B'.repeat(45), size: null }, en);
  expect(title).toBe('Navy straight jeans');
  expect(description).toContain('B'.repeat(45));
});
