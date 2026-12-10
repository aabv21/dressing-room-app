import type { Garment } from '../../closet/garmentRepository';
import { garment } from '../../test/garmentFixture';
import { buildLink, PAST_DAYS, pastDays, parseLogFor, parseOutfitLink, prefillSelection } from '../buildParams';

const TEE = '00000000-0000-4000-8000-000000000001';
const JEANS = '00000000-0000-4000-8000-000000000002';
const SHOES = '00000000-0000-4000-8000-000000000003';
const SHIRT = '00000000-0000-4000-8000-000000000004';
const SAVED = '00000000-0000-4000-8000-0000000000aa';

describe('pastDays', () => {
  test('are the 30 days before today, yesterday first', () => {
    const days = pastDays('2026-12-10');

    expect(PAST_DAYS).toBe(30);
    expect(days).toHaveLength(30);
    expect(days[0]).toBe('2026-12-09');
    expect(days.at(-1)).toBe('2026-11-10');
  });
});

describe('parseLogFor', () => {
  test.each([
    ['yesterday', '2026-12-09', '2026-12-09'],
    ['30 days ago', '2026-11-10', '2026-11-10'],
    ['31 days ago', '2026-11-09', null],
    ['today (logged where it always is)', '2026-12-10', null],
    ['a future day', '2026-12-11', null],
    ['not a day', 'yesterday', null],
    ['missing', undefined, null],
  ])('%s', (_, raw, expected) => {
    expect(parseLogFor(raw, '2026-12-10')).toBe(expected);
  });

  test('reads the first value of a repeated param', () => {
    expect(parseLogFor(['2026-12-08', '2026-12-07'], '2026-12-10')).toBe('2026-12-08');
  });
});

describe('parseOutfitLink', () => {
  test('keeps the distinct uuids in order, the occasion and the saved outfit id', () => {
    expect(parseOutfitLink({ ids: `${TEE},${JEANS},${TEE},${SHOES}`, occasion: 'office', saved: SAVED })).toEqual({
      ids: [TEE, JEANS, SHOES],
      skipped: 0,
      occasion: 'office',
      savedId: SAVED,
    });
  });

  test('a malformed id is skipped and counted; an unknown occasion and a malformed saved id are dropped', () => {
    expect(parseOutfitLink({ ids: `${TEE},../x,,${JEANS}`, occasion: 'gala', saved: 'outfit-1' })).toEqual({
      ids: [TEE, JEANS],
      skipped: 1,
      occasion: null,
      savedId: null,
    });
  });

  test('no ids, no link', () => {
    expect(parseOutfitLink({ occasion: 'office' })).toBeNull();
  });
});

describe('prefillSelection', () => {
  const byId = new Map<string, Garment>(
    [
      garment({ id: TEE, category: 't_shirt' }),
      garment({ id: JEANS, category: 'jeans' }),
      garment({ id: SHOES, category: 'sneakers' }),
      garment({ id: SHIRT, category: 'shirt' }),
    ].map((g) => [g.id, g]),
  );

  test('places each usable piece in its slot', () => {
    expect(prefillSelection([TEE, JEANS, SHOES], byId)).toEqual({ selection: { top: TEE, bottom: JEANS, shoes: SHOES }, dropped: 0 });
  });

  test('a piece not in the map (gone, in the laundry, not categorized) is dropped and counted', () => {
    expect(prefillSelection([TEE, '00000000-0000-4000-8000-0000000000ff', SHOES], byId)).toEqual({
      selection: { top: TEE, shoes: SHOES },
      dropped: 1,
    });
  });

  test('a second piece for a slot already taken counts as dropped too', () => {
    expect(prefillSelection([TEE, SHIRT, JEANS], byId)).toEqual({ selection: { top: SHIRT, bottom: JEANS }, dropped: 1 });
  });
});

describe('buildLink', () => {
  test('carries the ids, the occasion, the saved outfit and a fresh link stamp', () => {
    expect(buildLink({ garmentIds: [TEE, JEANS], occasion: 'office', savedId: SAVED }, 1234)).toEqual({
      pathname: '/build',
      params: { ids: `${TEE},${JEANS}`, occasion: 'office', saved: SAVED, link: '1234' },
    });
  });

  test('leaves out what the outfit has none of', () => {
    expect(buildLink({ garmentIds: [TEE, JEANS], occasion: null }, 5)).toEqual({
      pathname: '/build',
      params: { ids: `${TEE},${JEANS}`, link: '5' },
    });
  });
});
