// A saved item's full photo as a cache file, for the upload queue to copy like any picked photo.
import { File, Paths } from 'expo-file-system';

import { signedPhotoUrls } from '../closet/garmentRepository';
import { wishlistPhotoPath, type WishlistItem } from './wishlistRepository';

/** The file's URI, for the caller to delete; null when there's no such photo; throws when it can't be signed or downloaded. */
export async function downloadWishlistPhoto(item: Pick<WishlistItem, 'id' | 'user_id'>): Promise<string | null> {
  const path = wishlistPhotoPath(item.user_id, item.id, 'full');
  const url = (await signedPhotoUrls([path])).get(path);
  if (url === undefined) return null;
  const target = new File(Paths.cache, `wishlist-${item.id}.webp`);
  // Left by a download that was cut off: an existing target would be refused.
  if (target.exists) target.delete();
  return (await File.downloadFileAsync(url, target)).uri;
}
