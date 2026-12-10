/** @jest-environment node */
// supabase/functions/_shared/__tests__/duplicates.test.ts
import type { GarmentCategory } from '../catalog.ts';
import { type DuplicateCandidate, findDuplicates, MAX_DUPLICATES } from '../duplicates.ts';
import type { GarmentAttributes } from '../extraction.ts';
import type { RuleGarment } from '../outfitRules.ts';

let nextId = 0;
function garment(category: GarmentCategory, overrides: Partial<RuleGarment> = {}): RuleGarment {
  nextId += 1;
  return {
    id: `g${String(nextId).padStart(3, '0')}`,
    category,
    colors: ['white'],
    pattern: 'solid',
    formality: 2,
    seasons: [],
    warmth: 1,
    fit: 'regular',
    status: 'available',
    last_worn_at: null,
    wear_count: 0,
    suggest: true,
    updated_at: '2026-11-01T00:00:00Z',
    pinned_on: null,
    ...overrides,
  };
}

const item = (overrides: Partial<GarmentAttributes> = {}): GarmentAttributes => ({
  category: 't_shirt',
  colors: ['white'],
  pattern: 'solid',
  material: 'cotton',
  formality: 2,
  seasons: ['spring', 'summer'],
  warmth: 1,
  fit: 'regular',
  occasions: ['home'],
  ...overrides,
});

describe('findDuplicates', () => {
  it('matches the same category with an overlapping primary color', () => {
    const tee = garment('t_shirt', { colors: ['gray', 'white'] });
    const reverse = garment('t_shirt', { colors: ['white'] });
    expect(findDuplicates(item({ colors: ['white', 'navy'] }), [tee, reverse]).sort()).toEqual([tee.id, reverse.id].sort());
    expect(findDuplicates(item({ colors: ['navy', 'white'] }), [garment('t_shirt', { colors: ['white'] })])).toHaveLength(1);
  });

  it('ignores another category, another primary color, a different known pattern and a donated garment', () => {
    const closet = [
      garment('shirt', { colors: ['white'] }),
      garment('t_shirt', { colors: ['black'] }),
      garment('t_shirt', { colors: ['white'], pattern: 'striped' }),
      garment('t_shirt', { colors: ['white'], status: 'donated' }),
    ];
    expect(findDuplicates(item(), closet)).toEqual([]);
  });

  it('keeps a garment in the laundry, lent or out of suggestions, and an unknown pattern on either side', () => {
    const closet = [
      garment('t_shirt', { status: 'laundry' }),
      garment('t_shirt', { status: 'lent' }),
      garment('t_shirt', { suggest: false, pattern: null }),
    ];
    expect(findDuplicates(item(), closet)).toHaveLength(3);
    expect(findDuplicates(item({ pattern: null }), [garment('t_shirt', { pattern: 'striped' })])).toHaveLength(1);
  });

  it('has none without a known color', () => {
    expect(findDuplicates(item({ colors: [] }), [garment('t_shirt')])).toEqual([]);
  });

  it(`orders the closest first and keeps at most ${String(MAX_DUPLICATES)}`, () => {
    const secondaryOnly = garment('t_shirt', { colors: ['gray', 'white'] });
    const unknownPattern = garment('t_shirt', { pattern: null });
    const farFormality = garment('t_shirt', { formality: 5 });
    const exact = garment('t_shirt');
    const extra = garment('t_shirt', { colors: ['black', 'white'] });
    const ids = findDuplicates(item(), [secondaryOnly, unknownPattern, farFormality, extra, exact]);
    expect(ids).toEqual([exact.id, farFormality.id, unknownPattern.id]);
  });

  it('reads only the fields it compares, so a closet row of another shape works', () => {
    const row: DuplicateCandidate = { id: 'row-1', category: 't_shirt', colors: ['white'], pattern: 'solid', formality: 2, status: 'lent' };
    expect(findDuplicates({ category: 't_shirt', colors: ['white'], pattern: null, formality: null }, [row])).toEqual(['row-1']);
  });
});

describe('findDuplicates, strict (the note on a new upload)', () => {
  const strict = { strict: true };
  const tee = (extra: Partial<DuplicateCandidate>): DuplicateCandidate => ({
    id: 'owned', category: 't_shirt', colors: ['white'], pattern: 'solid', formality: 2, status: 'available', ...extra,
  });

  it('also needs the same material and fit when both pieces have them', () => {
    expect(findDuplicates(item(), [tee({ material: 'cotton', fit: 'regular' })], strict)).toEqual(['owned']);
    expect(findDuplicates(item(), [tee({ material: 'linen', fit: 'regular' })], strict)).toEqual([]);
    expect(findDuplicates(item(), [tee({ material: 'cotton', fit: 'oversized' })], strict)).toEqual([]);
  });

  it('a missing value on either side rules nothing out', () => {
    expect(findDuplicates(item(), [tee({ material: null, fit: null })], strict)).toEqual(['owned']);
    expect(findDuplicates(item(), [tee({})], strict)).toEqual(['owned']);
    expect(findDuplicates(item({ material: null, fit: null }), [tee({ material: 'linen', fit: 'loose' })], strict)).toEqual(['owned']);
  });

  it('the buy check stays broad: another fabric or fit still counts', () => {
    expect(findDuplicates(item(), [tee({ material: 'linen', fit: 'oversized' })])).toEqual(['owned']);
  });
});
