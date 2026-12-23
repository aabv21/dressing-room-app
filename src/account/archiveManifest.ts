// The export file's layout, version 2: `manifest.json` plus `photos/`, and the only entry names an
// import accepts (docs/architecture.md#exporting-and-importing-a-closet).

import type { DataExport } from './accountClient';

export const FORMAT_VERSION = 2;
export const MANIFEST_NAME = 'manifest.json';

export type PhotoKind = 'full' | 'thumb';
export const PHOTO_KINDS: readonly PhotoKind[] = ['full', 'thumb'];

export const garmentPhotoEntry = (id: string, kind: PhotoKind): string => `photos/${id}/${kind}.webp`;
export const wearPhotoEntry = (id: string, kind: PhotoKind): string => `photos/wears/${id}/${kind}.webp`;
export const wishlistPhotoEntry = (id: string, kind: PhotoKind): string => `photos/wishlist/${id}/${kind}.webp`;

// Lowercase uuids only, as Postgres prints them: the writer never names anything else.
const PHOTO_ENTRY = /^photos\/(?:(?:wears|wishlist)\/)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/(?:full|thumb)\.webp$/;

/** Whether an export can hold an entry by this name: the manifest or one of the photo paths above. */
export function isEntryName(name: string): boolean {
  return name === MANIFEST_NAME || PHOTO_ENTRY.test(name);
}

/** `export-data`'s answer with each photo link replaced by its entry name in the file. */
export type ArchiveManifest = { formatVersion: typeof FORMAT_VERSION } & DataExport;

export type PhotoDownload = { url: string; entry: string };

/** The manifest and the photos to fetch into it; a photo whose name an import would refuse is left out. */
export function buildManifest(data: DataExport): { manifest: ArchiveManifest; downloads: PhotoDownload[] } {
  const downloads: PhotoDownload[] = [];
  const named = (url: string | null, entry: string): string | null => {
    if (url === null || !isEntryName(entry)) return null;
    downloads.push({ url, entry });
    return entry;
  };
  const photos = data.photos.map(({ garmentId, full, thumb }) => ({
    garmentId,
    full: named(full, garmentPhotoEntry(garmentId, 'full')),
    thumb: named(thumb, garmentPhotoEntry(garmentId, 'thumb')),
  }));
  const wearPhotos = data.wearPhotos.map(({ wearId, full, thumb }) => ({
    wearId,
    full: named(full, wearPhotoEntry(wearId, 'full')),
    thumb: named(thumb, wearPhotoEntry(wearId, 'thumb')),
  }));
  const wishlistPhotos = data.wishlistPhotos.map(({ itemId, full, thumb }) => ({
    itemId,
    full: named(full, wishlistPhotoEntry(itemId, 'full')),
    thumb: named(thumb, wishlistPhotoEntry(itemId, 'thumb')),
  }));
  return { manifest: { formatVersion: FORMAT_VERSION, ...data, photos, wearPhotos, wishlistPhotos }, downloads };
}
