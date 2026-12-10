// The product photo `import-link` answered, written to the cache so the screen can show it and the
// upload queue can copy it like any picked photo.
import * as Crypto from 'expo-crypto';
import { File, Paths } from 'expo-file-system';

import { deletePhoto } from '../closet/upload/preparePhoto';
import type { LinkImage } from './linkImportClient';

const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const;

/** The cache file's URI; throws when it can't be written (a full disk). */
export async function saveLinkPhoto(image: LinkImage): Promise<string> {
  const file = new File(Paths.cache, `link-${Crypto.randomUUID()}.${EXTENSIONS[image.mediaType]}`);
  file.create();
  await file.write(image.data, { encoding: 'base64' });
  return file.uri;
}

export function deleteLinkPhoto(uri: string): void {
  deletePhoto(uri);
}
