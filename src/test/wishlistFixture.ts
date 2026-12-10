import type { WishlistItem } from '../wishlist/wishlistRepository';

/** A saved item as `listWishlist` returns it: navy jeans worth thinking over, with no price, brand or note. */
export function wishlistItem(overrides: Partial<WishlistItem> = {}): WishlistItem {
  return {
    id: 'item-1',
    user_id: 'user-1',
    category: 'jeans',
    colors: ['navy'],
    pattern: 'solid',
    material: 'denim',
    formality: 2,
    seasons: ['autumn'],
    warmth: 2,
    fit: 'regular',
    occasions: ['university'],
    price: null,
    currency: null,
    brand: null,
    note: null,
    verdict: 'think',
    duplicate_ids: [],
    new_outfits: 6,
    checked_at: '2026-12-01T12:00:00Z',
    created_at: '2026-12-01T12:00:00Z',
    updated_at: '2026-12-01T12:00:00Z',
    ...overrides,
  };
}
