import { insertableDetails, parseStoredDetails, type GarmentDetails } from '../garmentDetails';

const FULL: GarmentDetails = { price: 129900, currency: 'COP', brand: 'Acme', notes: 'Linen shirt · Navy', attributes: null };

describe('parseStoredDetails: what a queued photo carries to its garment', () => {
  test('reads back what was stored', () => {
    expect(parseStoredDetails(JSON.stringify(FULL))).toEqual(FULL);
  });

  test.each([null, '', 'not json', '[]', '42', JSON.stringify({ price: null, currency: null, brand: null, notes: null })])('%j reads as none', (text) => {
    expect(parseStoredDetails(text)).toBeNull();
  });

  test('a price without its currency, or a currency that is not a code, drops both', () => {
    expect(parseStoredDetails(JSON.stringify({ ...FULL, currency: null }))).toEqual({ ...FULL, price: null, currency: null });
    expect(parseStoredDetails(JSON.stringify({ ...FULL, currency: 'pesos' }))).toEqual({ ...FULL, price: null, currency: null });
  });

  test('a price the column can\'t hold drops both', () => {
    expect(parseStoredDetails(JSON.stringify({ ...FULL, price: -1 }))).toEqual({ ...FULL, price: null, currency: null });
    expect(parseStoredDetails(JSON.stringify({ ...FULL, price: 100_000_000 }))).toEqual({ ...FULL, price: null, currency: null });
  });

  test('a brand over 60 characters or notes over 500 are dropped; blank ones too', () => {
    expect(parseStoredDetails(JSON.stringify({ ...FULL, brand: 'b'.repeat(61), notes: 'n'.repeat(501) }))).toEqual({
      ...FULL,
      brand: null,
      notes: null,
    });
    expect(parseStoredDetails(JSON.stringify({ ...FULL, brand: '   ' }))).toEqual({ ...FULL, brand: null });
  });
});

describe('insertableDetails', () => {
  test('only the columns that hold a value', () => {
    expect(insertableDetails(FULL)).toEqual({ price: 129900, currency: 'COP', brand: 'Acme', notes: 'Linen shirt · Navy' });
    expect(insertableDetails({ price: null, currency: null, brand: 'Acme', notes: null, attributes: null })).toEqual({ brand: 'Acme' });
    expect(insertableDetails(null)).toEqual({});
  });
});

describe('attributes a bought wishlist item brings', () => {
  const JEANS = {
    category: 'jeans',
    colors: ['navy'],
    pattern: 'solid',
    material: null,
    formality: 2,
    seasons: ['autumn'],
    warmth: 2,
    fit: 'regular',
    occasions: [],
  } as const;

  test('are read back and inserted as their columns', () => {
    const details = parseStoredDetails(JSON.stringify({ ...FULL, attributes: JEANS }));
    expect(details?.attributes).toEqual(JEANS);
    expect(insertableDetails(details)).toEqual({ price: 129900, currency: 'COP', brand: 'Acme', notes: 'Linen shirt · Navy', ...JEANS });
  });

  test('are enough on their own', () => {
    expect(parseStoredDetails(JSON.stringify({ attributes: JEANS }))).toEqual({ price: null, currency: null, brand: null, notes: null, attributes: JEANS });
  });

  test.each([
    ['an unknown category', { category: 'cape' }],
    ['no category', { category: null }],
    ['a color outside the catalog', { colors: ['navy', 'mauve'] }],
    ['four colors', { colors: ['navy', 'white', 'black', 'red'] }],
    ['a formality of 6', { formality: 6 }],
  ])('%s drops them all, so the photo is read as usual', (_label, broken) => {
    expect(parseStoredDetails(JSON.stringify({ ...FULL, attributes: { ...JEANS, ...broken } }))).toEqual(FULL);
  });

  test('a photo queued by an older build has none', () => {
    const older = { price: FULL.price, currency: FULL.currency, brand: FULL.brand, notes: FULL.notes };
    expect(parseStoredDetails(JSON.stringify(older))).toEqual(FULL);
  });
});
