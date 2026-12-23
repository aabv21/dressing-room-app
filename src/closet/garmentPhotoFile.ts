// A stored photo as a cache file: a wishlist item's for the upload queue, a garment's for the photo editor.
import { File, Paths } from 'expo-file-system';

import { garmentPhotoPath, signedPhotoUrls, type Garment } from './garmentRepository';

/**
 * The photo at the bucket's `path`, downloaded to the cache as `fileName`, for the caller to delete; null
 * when there's no such photo; throws when it can't be signed or downloaded.
 */
export async function downloadStoredPhoto(path: string, fileName: string): Promise<string | null> {
  const url = (await signedPhotoUrls([path])).get(path);
  if (url === undefined) return null;
  const target = new File(Paths.cache, fileName);
  // Left by a download that was cut off: an existing target would be refused.
  if (target.exists) target.delete();
  return (await File.downloadFileAsync(url, target)).uri;
}

/** The garment's full photo (784 px, often a cut-out with transparency), to edit. */
export function downloadGarmentPhoto(garment: Pick<Garment, 'id' | 'user_id'>): Promise<string | null> {
  return downloadStoredPhoto(garmentPhotoPath(garment.user_id, garment.id, 'full'), `garment-edit-${garment.id}.webp`);
}
