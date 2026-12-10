import { translate, type MessageKey } from '../../i18n';
import { garment } from '../../test/garmentFixture';
import { foldText, matchesSearch } from '../closetSearch';

const es = (key: MessageKey, params?: Readonly<Record<string, string | number>>): string => translate('es', key, params);
const en = (key: MessageKey, params?: Readonly<Record<string, string | number>>): string => translate('en', key, params);

const shirt = garment({ id: 'shirt', category: 'shirt', colors: ['blue'], material: 'cotton', pattern: 'striped' });
const jeans = garment({ id: 'jeans', category: 'jeans', colors: ['navy'], material: 'denim' });

test('foldText lowers the case and drops the accents', () => {
  expect(foldText('Algodón ÁRBOL Ñandú')).toBe('algodon arbol nandu');
});

test('a Spanish word matches the label shown in Spanish, whatever its case', () => {
  expect(matchesSearch(shirt, 'camisa', es)).toBe(true);
  expect(matchesSearch(shirt, 'CAMISA', es)).toBe(true);
  expect(matchesSearch(jeans, 'camisa', es)).toBe(false);
});

test('a query without accents matches a label with them', () => {
  expect(matchesSearch(shirt, 'algodon', es)).toBe(true);
  expect(matchesSearch(jeans, 'algodon', es)).toBe(false);
});

test('every word must match some attribute', () => {
  expect(matchesSearch(shirt, 'camisa  azul', es)).toBe(true);
  expect(matchesSearch(shirt, 'camisa negro', es)).toBe(false);
});

test('the slot, pattern, status, season and occasion labels count too', () => {
  const worn = garment({ category: 't_shirt', status: 'laundry', seasons: ['summer'], occasions: ['office'] });
  expect(matchesSearch(worn, 'partes de arriba', es)).toBe(true);
  expect(matchesSearch(worn, 'lavanderia', es)).toBe(true);
  expect(matchesSearch(shirt, 'striped', en)).toBe(true);
  expect(matchesSearch(worn, 'summer office', en)).toBe(true);
});

test('a garment with no category answers to its shown name', () => {
  expect(matchesSearch(garment({ category: null }), 'prenda nueva', es)).toBe(true);
});

test('an empty or blank query matches everything', () => {
  expect(matchesSearch(jeans, '', es)).toBe(true);
  expect(matchesSearch(jeans, '   ', es)).toBe(true);
});

test("the user's own brand and notes match, folded like the labels", () => {
  const tagged = garment({ category: 'shirt', brand: 'Zará', notes: 'Regalo de la abuela', size: 'XL' });
  expect(matchesSearch(tagged, 'zara', en)).toBe(true);
  expect(matchesSearch(tagged, 'camisa abuela', es)).toBe(true);
  // A size would match half the closet ("M"), so it isn't searched.
  expect(matchesSearch(tagged, 'xl', en)).toBe(false);
});

test('a garment with no brand or notes (or cached by an older build) still searches by its labels', () => {
  const older = { ...garment({ category: 'shirt' }) } as Partial<ReturnType<typeof garment>>;
  delete older.brand;
  delete older.notes;
  expect(matchesSearch(older as ReturnType<typeof garment>, 'shirt', en)).toBe(true);
});
