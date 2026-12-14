// The photo copies the app leaves in its cache directory: the picker's copies (`ImagePicker/`), expo-camera's
// shots (`Camera/`) and garment-cutout's outputs. None outlives its screen (docs/app.md#photo-copies-in-the-cache).
import { Directory, File, Paths } from 'expo-file-system';

const PHOTO_CACHE_FOLDERS = ['ImagePicker', 'Camera', 'garment-cutout'] as const;

/** Older than this, a copy belongs to no screen still open or queue step still running: those take seconds. */
export const SWEEP_AFTER_MS = 10 * 60_000;

const cacheRoot = (): string => (Paths.cache.uri.endsWith('/') ? Paths.cache.uri : `${Paths.cache.uri}/`);

/** A copy in the app's cache (the picker's, say), the app's to delete; a gallery original never lives there. */
export function isCacheCopy(uri: string): boolean {
  return uri.startsWith(cacheRoot());
}

/** At launch: deletes the files in the three folders older than `SWEEP_AFTER_MS` (a file of unknown age stays). Never throws. */
export function sweepPhotoCaches(now: number = Date.now()): void {
  for (const name of PHOTO_CACHE_FOLDERS) {
    try {
      const folder = new Directory(Paths.cache, name);
      if (!folder.exists) continue;
      for (const entry of folder.list()) {
        if (!(entry instanceof File)) continue;
        const modified = entry.lastModified;
        if (modified === null || now - modified <= SWEEP_AFTER_MS) continue;
        try {
          entry.delete();
        } catch {
          // Gone meanwhile, or unreadable: the next launch tries again.
        }
      }
    } catch {
      // A folder that can't be listed stays for the OS to purge.
    }
  }
}

/** After a confirmed account deletion: removes the three folders whole. */
export function removePhotoCaches(): void {
  for (const name of PHOTO_CACHE_FOLDERS) {
    const folder = new Directory(Paths.cache, name);
    if (folder.exists) folder.delete();
  }
}
