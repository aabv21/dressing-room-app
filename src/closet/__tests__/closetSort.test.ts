import { kvRemove } from '../../lib/kv';
import { garment } from '../../test/garmentFixture';
import { CLOSET_SORTS, closetSortKey, readClosetSort, sortGarments, writeClosetSort } from '../closetSort';
import type { Garment } from '../garmentRepository';

const ids = (garments: readonly Garment[]): string[] => garments.map((g) => g.id);

// Newest first, as the closet lists them.
const closet: Garment[] = [
  garment({ id: 'new', created_at: '2026-12-05T00:00:00Z', category: 'jeans', colors: ['white'], wear_count: 0 }),
  garment({
    id: 'worn',
    created_at: '2026-11-20T00:00:00Z',
    category: 't_shirt',
    colors: ['black', 'white'],
    wear_count: 9,
    last_worn_at: '2026-12-01T00:00:00Z',
  }),
  garment({
    id: 'forgotten',
    created_at: '2026-06-01T00:00:00Z',
    category: 'sneakers',
    colors: ['red'],
    wear_count: 9,
    last_worn_at: '2026-07-01T00:00:00Z',
  }),
  garment({ id: 'unread', created_at: '2026-05-01T00:00:00Z', category: null, colors: [], wear_count: 1, last_worn_at: '2026-08-01T00:00:00Z' }),
];

test('the sorts, newest first by default', () => {
  expect(CLOSET_SORTS).toEqual(['newest', 'oldest', 'mostWorn', 'longestUnworn', 'color', 'category']);
  expect(ids(sortGarments(closet, 'newest'))).toEqual(['new', 'worn', 'forgotten', 'unread']);
  expect(ids(sortGarments(closet, 'oldest'))).toEqual(['unread', 'forgotten', 'worn', 'new']);
});

test('most worn: more wears first, a tie goes to the one worn more recently', () => {
  expect(ids(sortGarments(closet, 'mostWorn'))).toEqual(['worn', 'forgotten', 'unread', 'new']);
});

test('longest unworn: by the last wear, or the day it was added when never worn', () => {
  // forgotten: worn 07-01; unread: 08-01; worn: 12-01; new: added 12-05, never worn.
  expect(ids(sortGarments(closet, 'longestUnworn'))).toEqual(['forgotten', 'unread', 'worn', 'new']);
});

test('longest unworn: a tie goes to the one with fewer wears', () => {
  const tie = [
    garment({ id: 'many', wear_count: 5, last_worn_at: '2026-10-01T00:00:00Z' }),
    garment({ id: 'few', wear_count: 1, last_worn_at: '2026-10-01T00:00:00Z' }),
  ];
  expect(ids(sortGarments(tie, 'longestUnworn'))).toEqual(['few', 'many']);
});

test('by color: the first color in palette order, colorless last', () => {
  // Palette order: black, white, …, red.
  expect(ids(sortGarments(closet, 'color'))).toEqual(['worn', 'new', 'forgotten', 'unread']);
});

test('by category: catalog order, uncategorized last, ties newest first', () => {
  const tees = [
    garment({ id: 'old-tee', category: 't_shirt', created_at: '2026-01-01T00:00:00Z' }),
    garment({ id: 'new-tee', category: 't_shirt', created_at: '2026-02-01T00:00:00Z' }),
  ];
  expect(ids(sortGarments([...closet, ...tees], 'category'))).toEqual(['worn', 'new-tee', 'old-tee', 'new', 'forgotten', 'unread']);
});

test('sorting never reorders the list it was given', () => {
  const copy = [...closet];
  sortGarments(closet, 'oldest');
  expect(closet).toEqual(copy);
});

test("each user's sort is kept on the device, newest when unknown", () => {
  kvRemove(closetSortKey('user-1'));
  kvRemove(closetSortKey('user-2'));
  expect(closetSortKey('user-1')).toBe('closetSort.user-1');
  expect(readClosetSort('user-1')).toBe('newest');

  writeClosetSort('user-1', 'mostWorn');

  expect(readClosetSort('user-1')).toBe('mostWorn');
  expect(readClosetSort('user-2')).toBe('newest');
});
