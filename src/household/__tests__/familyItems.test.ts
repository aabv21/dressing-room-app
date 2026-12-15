import { translate } from '../../i18n';
import type { FamilyGarment } from '../householdRepository';
import { familyGridItems } from '../familyItems';
import type { Household } from '../householdModel';

const t = (key: Parameters<typeof translate>[1], params?: Parameters<typeof translate>[2]) => translate('en', key, params);

const HOME: Household = {
  id: 'h-1',
  name: 'Home',
  role: 'member',
  members: [
    { userId: 'ana', displayName: 'Ana', role: 'owner', joinedAt: '2026-12-01T10:00:00Z' },
    { userId: 'bea', displayName: 'Bea', role: 'member', joinedAt: '2026-12-02T10:00:00Z' },
    { userId: 'cata', displayName: 'Cata', role: 'member', joinedAt: '2026-12-03T10:00:00Z' },
  ],
};

const piece = (overrides: Partial<FamilyGarment>): FamilyGarment => ({
  id: 'g-1',
  user_id: 'bea',
  category: 'blouse',
  colors: ['white'],
  pattern: null,
  material: null,
  seasons: [],
  status: 'available',
  lent_to: null,
  photo_version: 2,
  brand: null,
  size: null,
  created_at: '2026-12-10T10:00:00Z',
  ...overrides,
});

test('each piece is labelled with its kind and whose it is, its thumbnail cached by photo version', () => {
  const [item] = familyGridItems([piece({})], new Map([['g-1', 'https://signed/thumb']]), HOME, 'ana', t);
  expect(item).toEqual({ id: 'g-1', thumbUri: 'https://signed/thumb', cacheKey: 'g-1:thumb:2', wearCount: 0, label: 'Blouse', caption: "Bea's" });
});

test('who has a lent piece: me, another member, or someone outside the app', () => {
  const items = familyGridItems(
    [
      piece({ id: 'mine', status: 'lent', lent_to: 'ana' }),
      piece({ id: 'cata', status: 'lent', lent_to: 'cata' }),
      piece({ id: 'out', status: 'lent', lent_to: null }),
      piece({ id: 'wash', status: 'laundry' }),
    ],
    new Map(),
    HOME,
    'ana',
    t,
  );
  expect(items.map((item) => item.badge)).toEqual(['With you', 'With Cata', 'Lent out', 'In the laundry']);
});

test('a piece of no one in the household (a stale list) shows no owner rather than a wrong one', () => {
  const [item] = familyGridItems([piece({ user_id: 'gone' })], new Map(), HOME, 'ana', t);
  expect(item?.caption).toBeUndefined();
});
