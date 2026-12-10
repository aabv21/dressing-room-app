import { wishlistItem } from '../../test/wishlistFixture';
import { detailsFromWishlist } from '../boughtDetails';

const ATTRIBUTES = {
  category: 'jeans',
  colors: ['navy'],
  pattern: 'solid',
  material: 'denim',
  formality: 2,
  seasons: ['autumn'],
  warmth: 2,
  fit: 'regular',
  occasions: ['university'],
};

test('a bought item carries its price, brand and attributes to the garment, and leaves its note behind', () => {
  const item = wishlistItem({ price: 129900, currency: 'COP', brand: 'Acme', note: 'Wait for the sale' });
  expect(detailsFromWishlist(item)).toEqual({ price: 129900, currency: 'COP', brand: 'Acme', notes: null, attributes: ATTRIBUTES });
});

test('an item saved without a price or brand still carries its attributes', () => {
  expect(detailsFromWishlist(wishlistItem())).toEqual({ price: null, currency: null, brand: null, notes: null, attributes: ATTRIBUTES });
});
