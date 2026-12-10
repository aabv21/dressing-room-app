import { garment } from '../../test/garmentFixture';
import { duplicateOf } from '../duplicates';
import type { Garment } from '../garmentRepository';

const SHIRT: Partial<Garment> = { category: 'shirt', colors: ['navy'], pattern: 'solid', extraction_status: 'done' };
const original = (overrides: Partial<Garment> = {}): Garment =>
  garment({ ...SHIRT, id: 'original', created_at: '2026-11-01T12:00:00Z', ...overrides });
const upload = (overrides: Partial<Garment> = {}): Garment => garment({ ...SHIRT, id: 'upload', created_at: '2026-12-10T12:00:00Z', ...overrides });

test('an exact duplicate answers the piece already in the closet', () => {
  expect(duplicateOf(upload(), [upload(), original()])?.id).toBe('original');
});

test('the same category in another color is no duplicate', () => {
  expect(duplicateOf(upload(), [original({ colors: ['white'] })])).toBeNull();
});

test.each(['lent', 'laundry'] as const)('a %s original still counts', (status) => {
  expect(duplicateOf(upload(), [original({ status })])?.id).toBe('original');
});

test('a donated or sold original has left the closet', () => {
  expect(duplicateOf(upload(), [original({ status: 'donated' })])).toBeNull();
  expect(duplicateOf(upload(), [original({ status: 'donated', sold: true })])).toBeNull();
});

test('of two photos of one shirt, only the later upload has a duplicate', () => {
  const first = upload({ id: 'a-first' });
  const second = upload({ id: 'b-second', created_at: '2026-12-10T12:00:01Z' });
  expect(duplicateOf(second, [first, second])?.id).toBe('a-first');
  expect(duplicateOf(first, [first, second])).toBeNull();
  const sameInstant = upload({ id: 'b-second' });
  expect(duplicateOf(sameInstant, [first, sameInstant])?.id).toBe('a-first');
  expect(duplicateOf(first, [first, sameInstant])).toBeNull();
});

test('nothing is compared before the attributes are read', () => {
  expect(duplicateOf(upload({ extraction_status: 'pending' }), [original()])).toBeNull();
  expect(duplicateOf(upload({ extraction_status: 'failed', category: null }), [original()])).toBeNull();
});
