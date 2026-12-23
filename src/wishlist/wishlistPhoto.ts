// A saved item's full photo as a cache file, for the upload queue to copy like any picked photo.
import { downloadStoredPhoto } from '../closet/garmentPhotoFile';
import { wishlistPhotoPath, type WishlistItem } from './wishlistRepository';

/** The file's URI, for the caller to delete; null when there's no such photo; throws when it can't be signed or downloaded. */
export function downloadWishlistPhoto(item: Pick<WishlistItem, 'id' | 'user_id'>): Promise<string | null> {
  return downloadStoredPhoto(wishlistPhotoPath(item.user_id, item.id, 'full'), `wishlist-${item.id}.webp`);
}
