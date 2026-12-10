// What "I bought it" prefills in the new garment (docs/app.md#wishlist-srcwishlist).
import { savedAttributesFrom } from '../../supabase/functions/_shared/savedAttributes.ts';
import type { GarmentDetails } from '../closet/garmentDetails';
import type { WishlistItem } from './wishlistRepository';

/** The note stays behind: it's about the decision, not the garment. */
export function detailsFromWishlist(item: WishlistItem): GarmentDetails {
  return { price: item.price, currency: item.currency, brand: item.brand, notes: null, attributes: savedAttributesFrom(item) };
}
