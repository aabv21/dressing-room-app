import { garment } from '../../test/garmentFixture';
import type { Garment } from '../garmentRepository';
import { autoMovedGarments, laundryGarments } from '../laundry';

const closet = [
  garment({ id: 'washing', status: 'laundry', laundry_wear_id: 'wear-1' }),
  garment({ id: 'clean', status: 'available' }),
  garment({ id: 'by-hand', status: 'laundry' }),
  garment({ id: 'gone', status: 'donated' }),
  garment({ id: 'lent', status: 'lent', laundry_wear_id: null }),
];

test('the laundry is every active garment in it, in closet order', () => {
  expect(laundryGarments(closet).map((g) => g.id)).toEqual(['washing', 'by-hand']);
});

test('the automatic moves are the laundry garments a wear sent there', () => {
  expect(autoMovedGarments(closet).map((g) => g.id)).toEqual(['washing']);
});

test('a garment that left the laundry is no automatic move, whatever its stale marker says', () => {
  expect(autoMovedGarments([garment({ id: 'back', status: 'available', laundry_wear_id: 'wear-1' })])).toEqual([]);
});

test('a row read before the laundry columns existed (no marker at all) is no automatic move', () => {
  const legacy = { ...garment({ id: 'old', status: 'laundry' }) } as Partial<Garment>;
  delete legacy.laundry_wear_id;

  expect(autoMovedGarments([legacy as Garment])).toEqual([]);
});
