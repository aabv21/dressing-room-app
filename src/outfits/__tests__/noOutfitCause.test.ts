import type { Garment } from '../../closet/garmentRepository';
import { garment } from '../../test/garmentFixture';
import { noOutfitCause } from '../noOutfitCause';

let next = 0;
function piece(category: NonNullable<Garment['category']>, overrides: Partial<Garment> = {}): Garment {
  next += 1;
  return garment({ id: `g-${String(next)}`, category, extraction_status: 'done', ...overrides });
}

const top = (overrides: Partial<Garment> = {}): Garment => piece('t_shirt', overrides);
const bottom = (overrides: Partial<Garment> = {}): Garment => piece('jeans', overrides);
const dress = (overrides: Partial<Garment> = {}): Garment => piece('dress', overrides);
const shoes = (overrides: Partial<Garment> = {}): Garment => piece('sneakers', overrides);

const excluded = { suggest: false } as const;

describe('each cause', () => {
  test('no shoes at all', () => {
    expect(noOutfitCause([top(), bottom()])).toEqual({ kind: 'no_shoes' });
  });

  test.each([
    ['out of suggestions', excluded],
    ['lent', { status: 'lent' }],
    ['in the laundry but out of suggestions', { status: 'laundry', suggest: false }],
  ] as const)('every pair %s', (_label, overrides) => {
    expect(noOutfitCause([top(), bottom(), shoes(overrides), shoes({ ...excluded })])).toEqual({
      kind: 'shoes_unavailable',
    });
  });

  test.each([
    ['the only pair of shoes', [top(), bottom(), shoes({ status: 'laundry' })]],
    ['every top', [top({ status: 'laundry' }), bottom(), shoes()]],
    ['the tops and the bottoms', [top({ status: 'laundry' }), bottom({ status: 'laundry' }), shoes()]],
    ['the only dress', [dress({ status: 'laundry' }), shoes()]],
    ['the shoes, with the bottoms lent and a dress', [top(), bottom({ status: 'lent' }), dress(), shoes({ status: 'laundry' })]],
  ] as const)('%s in the laundry, which a laundry day would fix', (_label, pieces) => {
    expect(noOutfitCause(pieces)).toEqual({ kind: 'laundry' });
  });

  test.each([
    [[top()], ['bottom']],
    [[bottom()], ['top']],
    [[piece('coat')], ['top', 'bottom']],
  ] as const)('no top-and-bottom pair and no dress: %#', (pieces, missing) => {
    expect(noOutfitCause([...pieces, shoes()])).toEqual({ kind: 'no_base', missing });
  });

  test.each([
    ['the tops', [top({ status: 'lent' }), bottom()], 'top'],
    ['the bottoms', [top(), bottom({ status: 'lent' })], 'bottom'],
    ['both, tops first', [top({ status: 'lent' }), bottom({ status: 'lent' })], 'top'],
    ['the only dress', [dress({ status: 'lent' })], 'one_piece'],
    ['a dress beside a top and a bottom: the pair goes first', [top(), bottom({ status: 'lent' }), dress({ status: 'lent' })], 'bottom'],
    ['the tops, with the bottoms in the laundry', [top({ status: 'lent' }), bottom({ status: 'laundry' })], 'top'],
  ] as const)('%s lent, which washing alone would not fix', (_label, pieces, slot) => {
    expect(noOutfitCause([...pieces, shoes()])).toEqual({ kind: 'base_unavailable', slot });
  });

  test.each([
    ['the tops', [top(excluded), bottom()]],
    ['the bottoms', [top(), bottom(excluded)]],
    ['the only dress', [dress(excluded)]],
  ] as const)('%s out of suggestions', (_label, pieces) => {
    expect(noOutfitCause([...pieces, shoes()])).toEqual({ kind: 'all_excluded' });
  });
});

describe('priority', () => {
  test('missing shoes come before a missing base', () => {
    expect(noOutfitCause([piece('coat')])).toEqual({ kind: 'no_shoes' });
  });

  test('a laundry day that would still leave no outfit is not the cause', () => {
    expect(noOutfitCause([top(), shoes({ status: 'laundry' })])).toEqual({ kind: 'shoes_unavailable' });
  });

  test('unavailable shoes come before a missing base', () => {
    expect(noOutfitCause([shoes(excluded)])).toEqual({ kind: 'shoes_unavailable' });
  });

  test('a missing base comes before an excluded one', () => {
    expect(noOutfitCause([top(excluded), shoes()])).toEqual({ kind: 'no_base', missing: ['bottom'] });
  });

  test('a base in the laundry comes before an excluded one', () => {
    expect(noOutfitCause([top({ status: 'laundry' }), bottom(excluded), shoes()])).toEqual({
      kind: 'base_unavailable',
      slot: 'top',
    });
  });
});

describe('what never counts', () => {
  test('a donated pair of shoes is no shoes', () => {
    expect(noOutfitCause([top(), bottom(), shoes({ status: 'donated' })])).toEqual({ kind: 'no_shoes' });
  });

  test('an uncategorized garment fills no slot', () => {
    expect(noOutfitCause([top(), garment({ id: 'unread', category: null }), shoes()])).toEqual({
      kind: 'no_base',
      missing: ['bottom'],
    });
  });

  test('a row cached by an older build (no suggest field) counts as in suggestions', () => {
    const legacy = { ...shoes() } as Partial<Garment>;
    delete legacy.suggest;
    expect(noOutfitCause([top(), bottom(), legacy as Garment])).toBeNull();
  });
});

describe('a closet that can make an outfit', () => {
  test.each([
    ['a top, a bottom and shoes', [top(), bottom(), shoes()]],
    ['a dress and shoes', [dress(), shoes()]],
    ['an excluded pair beside a usable one', [dress(), shoes(excluded), shoes()]],
  ] as const)('%s has no cause: the day rules or "Not for me" emptied the list', (_label, pieces) => {
    expect(noOutfitCause(pieces)).toBeNull();
  });
});
